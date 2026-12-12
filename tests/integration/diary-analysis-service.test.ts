import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { AiProvider } from "@/server/ai/provider";
import type { DiaryAiResolution } from "@/server/diary/ai-config";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { computeDiaryContentHash } from "@/modules/diary/rules/hash";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * 日记分析（PDS-4）：预览不调用模型、hash 不一致 409、伪造证据丢弃、
 * 覆盖统计由服务端重算、AI 只写 DiaryAnalysisRun、AI 关闭时拒绝。
 */

const NOW = new Date("2026-12-12T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

let db: TestDatabase;
let ctx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({ prisma: db.prisma, timeZone: TIME_ZONE, now: NOW });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

beforeEach(async () => {
  await db.prisma.diaryAnalysisRun.deleteMany();
  await db.prisma.diaryMemoMirror.deleteMany();
  await db.prisma.workLog.deleteMany();
  await db.prisma.project.deleteMany();
  await db.prisma.auditEvent.deleteMany();
});

const ENABLED: DiaryAiResolution = {
  enabled: true,
  reason: "ready",
  ai: {
    enabled: true,
    baseUrl: "https://ai.example.com",
    apiKey: "test-key",
    model: "test-model",
    timeoutMs: 10_000,
  },
};

async function seed(): Promise<void> {
  const memoA = {
    content: "周一完成审核",
    tags: ["工作"],
    createTime: "2026-12-01T01:00:00.000Z",
    updateTime: "2026-12-01T01:00:00.000Z",
    displayTime: null,
  };
  const memoB = {
    content: "周二跑步 5 公里",
    tags: ["健身"],
    createTime: "2026-12-02T01:00:00.000Z",
    updateTime: "2026-12-02T01:00:00.000Z",
    displayTime: null,
  };
  await db.prisma.diaryMemoMirror.createMany({
    data: [
      {
        memosName: "memos/a",
        memosUid: "a",
        content: memoA.content,
        contentHash: computeDiaryContentHash(memoA),
        creatorName: "users/1",
        visibility: "PRIVATE",
        tagsJson: JSON.stringify(memoA.tags),
        attachmentsJson: "[]",
        createTime: new Date(memoA.createTime),
        updateTime: new Date(memoA.updateTime),
        localDate: "2026-12-01",
        syncedAt: NOW,
      },
      {
        memosName: "memos/b",
        memosUid: "b",
        content: memoB.content,
        contentHash: computeDiaryContentHash(memoB),
        creatorName: "users/1",
        visibility: "PRIVATE",
        tagsJson: JSON.stringify(memoB.tags),
        attachmentsJson: "[]",
        createTime: new Date(memoB.createTime),
        updateTime: new Date(memoB.updateTime),
        localDate: "2026-12-02",
        syncedAt: NOW,
      },
    ],
  });
  const project = await db.prisma.project.create({ data: { name: "测试项目" } });
  await db.prisma.workLog.create({
    data: {
      projectId: project.id,
      occurredAt: new Date("2026-12-01T03:00:00.000Z"),
      content: "完成审核流程",
      category: "GENERAL",
    },
  });
}

const INPUT = {
  analysisType: "CUSTOM" as const,
  periodStart: "2026-12-01",
  periodEnd: "2026-12-02",
  includePersonalOSContext: true,
  includeBodyMetrics: false,
  includeReviewText: false,
  question: null,
};

function makeProvider(output: unknown, onCall?: () => void): AiProvider {
  return {
    async complete() {
      onCall?.();
      return { text: JSON.stringify(output) };
    },
  };
}

describe("预览", () => {
  it("返回脱敏上下文、hash 与计数，且不调用模型", async () => {
    await seed();
    let called = 0;
    const service = createDiaryAnalysisService({
      resolution: ENABLED,
      provider: makeProvider({}, () => {
        called += 1;
      }),
    });
    const preview = await service.preview(INPUT, ctx, { weekStartsOn: 1 });
    expect(called).toBe(0);
    expect(preview.counts.memos).toBe(2);
    expect(preview.counts.work).toBe(1);
    expect(preview.contextHash).toMatch(/^[a-f0-9]{64}$/);
    expect(preview.model).toBe("test-model");
    expect(preview.excluded.length).toBeGreaterThan(0);
    expect(JSON.stringify(preview.context)).toContain("周一完成审核");
  });

  it("AI 未启用时抛 DIARY_AI_DISABLED", async () => {
    await seed();
    const service = createDiaryAnalysisService({
      resolution: { enabled: false, reason: "disabled", ai: { enabled: false, reason: "disabled" } },
    });
    await expect(service.preview(INPUT, ctx, { weekStartsOn: 1 })).rejects.toMatchObject({
      code: "DIARY_AI_DISABLED",
    });
  });

  it("上下文预算过小时抛 AI_CONTEXT_TOO_LARGE", async () => {
    await seed();
    const service = createDiaryAnalysisService({
      resolution: ENABLED,
      provider: makeProvider({}),
      maxChars: 10,
    });
    await expect(service.preview(INPUT, ctx, { weekStartsOn: 1 })).rejects.toMatchObject({
      code: "AI_CONTEXT_TOO_LARGE",
    });
  });
});

describe("生成", () => {
  it("hash 不一致返回 409 CONTEXT_CHANGED", async () => {
    await seed();
    const service = createDiaryAnalysisService({
      resolution: ENABLED,
      provider: makeProvider({}),
    });
    const preview = await service.preview(INPUT, ctx, { weekStartsOn: 1 });
    await expect(
      service.generate(
        { ...INPUT, contextHash: "0".repeat(64), confirm: true },
        ctx,
        { weekStartsOn: 1 },
      ),
    ).rejects.toMatchObject({ code: "CONTEXT_CHANGED", status: 409 });

    // 保证预览 hash 本身可用（避免误判为 hash 算法问题）
    expect(preview.contextHash).not.toBe("0".repeat(64));
  });

  it("丢弃不在白名单里的证据，并覆盖服务端统计", async () => {
    await seed();
    const service = createDiaryAnalysisService({
      resolution: ENABLED,
      provider: makeProvider({
        title: "本周回顾",
        executiveSummary: "完成审核并保持训练。",
        sections: [
          { domain: "WORK", summary: "完成审核", evidenceRefs: ["memos/a", "memos/forged"] },
          { domain: "FITNESS", summary: "伪造证据", evidenceRefs: ["memos/forged"] },
        ],
        observations: [
          {
            claim: "训练与工作并行",
            kind: "OBSERVATION",
            confidence: "MEDIUM",
            evidenceRefs: ["memos/a", "memos/b"],
            limitations: "",
          },
        ],
        openLoops: [{ item: "待补周报", evidenceRefs: ["work-log/forged"] }],
        suggestions: [
          {
            action: "下周保持一次训练",
            rationale: "已有一次记录",
            evidenceRefs: ["memos/b"],
            effort: "LOW",
          },
        ],
      }),
    });
    const preview = await service.preview(INPUT, ctx, { weekStartsOn: 1 });
    const generated = await service.generate(
      { ...INPUT, contextHash: preview.contextHash, confirm: true },
      ctx,
      { weekStartsOn: 1 },
    );

    expect(generated.droppedRefs).toBe(3);
    expect(generated.droppedItems).toBe(2);
    expect(generated.run.result.sections).toHaveLength(1);
    expect(generated.run.result.sections[0]?.evidenceRefs).toEqual(["memos/a"]);
    expect(generated.run.result.openLoops).toHaveLength(0);
    expect(generated.run.result.suggestions).toHaveLength(1);
    expect(generated.run.result.coverage.includedMemoCount).toBe(2);

    const saved = await db.prisma.diaryAnalysisRun.findMany();
    expect(saved).toHaveLength(1);
    const audit = await db.prisma.auditEvent.findFirst({
      where: { action: "DIARY_ANALYSIS_GENERATED" },
    });
    expect(audit?.actor).toBe("AI_PROPOSAL");
    // AI 不得触碰工作事实
    expect(await db.prisma.workLog.count()).toBe(1);
  });

  it("模型输出不是合法 JSON 时返回 AI_OUTPUT_INVALID", async () => {
    await seed();
    const service = createDiaryAnalysisService({
      resolution: ENABLED,
      provider: {
        async complete() {
          return { text: "这不是 JSON" };
        },
      },
    });
    const preview = await service.preview(INPUT, ctx, { weekStartsOn: 1 });
    await expect(
      service.generate({ ...INPUT, contextHash: preview.contextHash, confirm: true }, ctx, {
        weekStartsOn: 1,
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(await db.prisma.diaryAnalysisRun.count()).toBe(0);
  });
});
