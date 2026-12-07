import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { saveDailyReviewSchema, saveWeeklyReviewSchema } from "@/modules/review/schemas";
import type { AuditEventInput } from "@/server/audit/audit-service";
import { createFakeProvider, type FakeProvider } from "@/server/ai/fake-provider";
import { createAiService } from "@/server/ai/service";
import type { AiConfig } from "@/server/ai/config";
import { captureService } from "@/server/services/capture-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 4 集成：AI 建议 / 草稿只写 `suggestionJson` / `aiDraft`，
 * 业务事实不变；预览 hash 一致；输出非法不落库；未启用时 503。
 *
 * 全程 Fake Provider + 临时库，不访问外网。
 */

let db: TestDatabase;
let ctx: ServiceContext;
let audits: AuditEventInput[];

const READY_CONFIG: AiConfig = {
  enabled: true,
  baseUrl: "https://ai.example.com/v1",
  apiKey: "sk-integration-secret",
  model: "test-model",
  timeoutMs: 2000,
};

const NOW = new Date("2026-12-07T04:00:00.000Z");

beforeAll(async () => {
  db = await createTestDatabase();
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

beforeEach(() => {
  audits = [];
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: "Asia/Shanghai",
    now: NOW,
    recordAudit: async (event) => {
      audits.push(event);
    },
  });
});

function suggestionText(overrides: Partial<Record<string, unknown>> = {}): string {
  return JSON.stringify({
    suggestedDomain: "WORK",
    suggestedEntryType: null,
    suggestedProjectId: null,
    rationale: "提到客户与交付",
    confidence: "medium",
    ...overrides,
  });
}

async function createCapture(rawText = "明天和客户确认交付节点 zhang@example.com"): Promise<string> {
  const result = await captureService.create(
    { clientCaptureId: randomUUID(), rawText, domain: "UNCLASSIFIED" },
    ctx,
  );
  return result.capture.id;
}

function providerWith(...texts: string[]): FakeProvider {
  return createFakeProvider(texts.map((text) => ({ text })));
}

describe("预览：脱敏、hash 与白名单", () => {
  it("同一输入两次预览 hash 一致；邮箱被脱敏；排除项可见", async () => {
    const captureId = await createCapture();
    const ai = createAiService({ config: READY_CONFIG, provider: providerWith() });

    const input = { purpose: "capture-classify" as const, captureId };
    const first = await ai.preview(input, ctx);
    const second = await ai.preview(input, ctx);

    expect(first.contextHash).toBe(second.contextHash);
    const serialized = JSON.stringify(first.context);
    expect(serialized).not.toContain("zhang@example.com");
    expect(serialized).toContain("[已脱敏]");
    expect(first.maskedCount).toBeGreaterThan(0);
    expect(first.excluded).toContain("owner.email");
    expect(first.excluded).toContain("session");
    expect(first.model).toBe("test-model");
  });

  it("上下文变化后 hash 不一致 → 409，且不调用 Provider", async () => {
    const captureId = await createCapture("原始内容");
    const provider = providerWith(suggestionText());
    const ai = createAiService({ config: READY_CONFIG, provider });

    const preview = await ai.preview({ purpose: "capture-classify", captureId }, ctx);
    await db.prisma.quickCapture.update({
      where: { id: captureId },
      data: { rawText: "内容已改" },
    });

    const error = (await ai
      .generate(
        {
          purpose: "capture-classify",
          captureId,
          contextHash: preview.contextHash,
          confirm: true,
        },
        ctx,
      )
      .catch((e: unknown) => e)) as AppError;

    expect(error.code).toBe("CONFLICT");
    expect(provider.requests).toHaveLength(0);
  });
});

describe("快速记录分类建议", () => {
  it("生成后只写 suggestionJson：domain/status/projectId 不变，DTO 可读建议", async () => {
    const project = await db.prisma.project.create({ data: { name: "客户交付项目" } });
    const captureId = await createCapture();
    const provider = providerWith(
      suggestionText({ suggestedDomain: "WORK", suggestedProjectId: project.id }),
    );
    const ai = createAiService({ config: READY_CONFIG, provider });

    const preview = await ai.preview({ purpose: "capture-classify", captureId }, ctx);
    const result = await ai.generate(
      {
        purpose: "capture-classify",
        captureId,
        contextHash: preview.contextHash,
        confirm: true,
      },
      ctx,
    );

    expect(result).toMatchObject({
      purpose: "capture-classify",
      suggestion: { suggestedDomain: "WORK", suggestedProjectId: project.id },
    });

    const row = await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: captureId } });
    expect(row.domain).toBe("UNCLASSIFIED");
    expect(row.projectId).toBeNull();
    expect(row.status).toBe("DRAFT");
    expect(row.suggestionJson).not.toBeNull();

    const dto = await captureService.list({ page: 1, pageSize: 100 }, ctx);
    const listed = dto.items.find((item) => item.id === captureId);
    expect(listed?.suggestion).toMatchObject({
      suggestedDomain: "WORK",
      model: "test-model",
    });

    const audit = audits.find((event) => event.action === "AI_SUGGESTION_GENERATED");
    expect(audit).toMatchObject({ actor: "AI_PROPOSAL", entityType: "QuickCapture" });
    expect(audit?.afterJson).not.toContain("客户与交付");
    expect(audit?.afterJson).not.toContain("sk-integration-secret");
  });

  it("候选外的项目 id 被置 null", async () => {
    const captureId = await createCapture();
    const ai = createAiService({
      config: READY_CONFIG,
      provider: providerWith(suggestionText({ suggestedProjectId: "p-not-exists" })),
    });
    const preview = await ai.preview({ purpose: "capture-classify", captureId }, ctx);
    const result = await ai.generate(
      {
        purpose: "capture-classify",
        captureId,
        contextHash: preview.contextHash,
        confirm: true,
      },
      ctx,
    );
    expect(result).toMatchObject({ suggestion: { suggestedProjectId: null } });
  });

  it("非法 JSON / schema 不符 → 502，suggestionJson 不写", async () => {
    const captureId = await createCapture();
    const ai = createAiService({
      config: READY_CONFIG,
      provider: providerWith("not json", suggestionText({ extra: true })),
    });

    for (let i = 0; i < 2; i += 1) {
      const preview = await ai.preview({ purpose: "capture-classify", captureId }, ctx);
      const error = (await ai
        .generate(
          {
            purpose: "capture-classify",
            captureId,
            contextHash: preview.contextHash,
            confirm: true,
          },
          ctx,
        )
        .catch((e: unknown) => e)) as AppError;
      expect(error.code).toBe("AI_OUTPUT_INVALID");
    }

    const row = await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: captureId } });
    expect(row.suggestionJson).toBeNull();
    expect(audits).toHaveLength(0);
  });
});

describe("复盘草稿", () => {
  it("日草稿写入 aiDraft，finalText 仍为 null；用户保存文本不覆盖 aiDraft", async () => {
    const ai = createAiService({
      config: READY_CONFIG,
      provider: providerWith(JSON.stringify({ draft: "今天完成了两件事。" })),
    });
    const localDate = "2026-12-07";

    const preview = await ai.preview({ purpose: "daily-review-draft", localDate }, ctx);
    await ai.generate(
      { purpose: "daily-review-draft", localDate, contextHash: preview.contextHash, confirm: true },
      ctx,
    );

    const afterDraft = await db.prisma.dailyReview.findUniqueOrThrow({ where: { localDate } });
    expect(afterDraft.aiDraft).toBe("今天完成了两件事。");
    expect(afterDraft.finalText).toBeNull();

    const saved = await dailyReviewService.upsert(
      { localDate, highlights: "用户自己的记录" },
      ctx,
    );
    expect(saved.highlights).toBe("用户自己的记录");
    expect(saved.aiDraft).toBe("今天完成了两件事。");

    const audit = audits.filter((event) => event.action === "AI_DRAFT_GENERATED");
    expect(audit).toHaveLength(1);
    expect(audit[0]?.afterJson).not.toContain("今天完成了两件事");
  });

  it("输入 schema 不接受 aiDraft（用户无法覆盖/伪造 AI 草稿）", () => {
    expect(
      saveDailyReviewSchema.safeParse({ localDate: "2026-12-07", aiDraft: "伪造" }).success,
    ).toBe(false);
    expect(
      saveWeeklyReviewSchema.safeParse({ weekStartLocalDate: "2026-12-07", aiDraft: "伪造" })
        .success,
    ).toBe(false);
  });

  it("周草稿写入 aiDraft 与服务端重算的 factsJson", async () => {
    const ai = createAiService({
      config: READY_CONFIG,
      provider: providerWith(JSON.stringify({ draft: "本周完成 1 个任务。" })),
    });
    const weekStartLocalDate = "2026-12-07";

    const preview = await ai.preview(
      { purpose: "weekly-review-draft", weekStartLocalDate },
      ctx,
      { weekStartsOn: 1 },
    );
    await ai.generate(
      {
        purpose: "weekly-review-draft",
        weekStartLocalDate,
        contextHash: preview.contextHash,
        confirm: true,
      },
      ctx,
      { weekStartsOn: 1 },
    );

    const row = await db.prisma.weeklyReview.findUniqueOrThrow({ where: { weekStartLocalDate } });
    expect(row.aiDraft).toBe("本周完成 1 个任务。");
    expect(row.finalText).toBeNull();
    expect(JSON.parse(row.factsJson)).toMatchObject({
      weekStartLocalDate,
      timeZone: "Asia/Shanghai",
    });
    expect(row.factsJson).not.toContain("sk-integration-secret");
  });
});

describe("风险提示", () => {
  it("factRefs 越界条目被丢弃；全部越界 → 502", async () => {
    const project = await db.prisma.project.create({ data: { name: "风险项目" } });
    const task = await db.prisma.task.create({
      data: {
        title: "逾期任务",
        projectId: project.id,
        status: "TODO",
        dueAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });
    const raid = await db.prisma.raidItem.create({
      data: { type: "RISK", title: "客户依赖", status: "OPEN", projectId: project.id },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "上线里程碑",
        plannedAt: new Date("2026-12-20T00:00:00.000Z"),
      },
    });

    const validRisk = {
      title: "任务逾期",
      detail: "有逾期任务",
      severity: "high",
      factRefs: [`task:${task.id}`],
    };
    const invalidRisk = {
      title: "编造风险",
      detail: "引用不存在的事实",
      severity: "low",
      factRefs: ["task:not-exists"],
    };

    const ai = createAiService({
      config: READY_CONFIG,
      provider: providerWith(
        JSON.stringify({ risks: [validRisk, invalidRisk] }),
        JSON.stringify({ risks: [invalidRisk] }),
      ),
    });

    const preview = await ai.preview({ purpose: "risk-prompts" }, ctx);
    const serialized = JSON.stringify(preview.context);
    expect(serialized).toContain(`task:${task.id}`);
    expect(serialized).toContain(`raid:${raid.id}`);

    const first = await ai.generate(
      { purpose: "risk-prompts", contextHash: preview.contextHash, confirm: true },
      ctx,
    );
    expect(first).toMatchObject({ purpose: "risk-prompts", dropped: 1 });
    if (first.purpose === "risk-prompts") {
      expect(first.risks.map((risk) => risk.title)).toEqual(["任务逾期"]);
      expect(first.factCount).toBeGreaterThanOrEqual(3);
    }

    const preview2 = await ai.preview({ purpose: "risk-prompts" }, ctx);
    const error = (await ai
      .generate(
        { purpose: "risk-prompts", contextHash: preview2.contextHash, confirm: true },
        ctx,
      )
      .catch((e: unknown) => e)) as AppError;
    expect(error.code).toBe("AI_OUTPUT_INVALID");

    const riskAudit = audits.find((event) => event.action === "AI_RISKS_GENERATED");
    expect(riskAudit).toMatchObject({ actor: "AI_PROPOSAL" });
  });
});

describe("未启用 / 未配置", () => {
  it("disabled / unconfigured → 503，且不调用 Provider", async () => {
    const provider = providerWith(suggestionText());
    for (const config of [
      { enabled: false as const, reason: "disabled" as const },
      { enabled: false as const, reason: "unconfigured" as const, missing: ["AI_API_KEY"] },
    ]) {
      const ai = createAiService({ config, provider });
      const error = (await ai
        .preview({ purpose: "risk-prompts" }, ctx)
        .catch((e: unknown) => e)) as AppError;
      expect(error.code).toBe("AI_UNAVAILABLE");
      expect(error.status).toBe(503);
    }
    expect(provider.requests).toHaveLength(0);
  });
});
