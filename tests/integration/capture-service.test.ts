import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CAPTURE_STATUSES,
  createCaptureSchema,
  listCapturesQuerySchema,
  updateCaptureSchema,
} from "@/modules/capture/schemas";
import { CAPTURE_DOMAINS } from "@/modules/work/enums";
import { captureService } from "@/server/services/capture-service";
import { conversionService } from "@/server/services/conversion-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/** Phase 1 T20：幂等、原文逐字保存、五领域、筛选分页与未登录 401。 */
let db: TestDatabase;
let ctx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: "Asia/Shanghai",
    now: new Date("2026-12-03T02:00:00.000Z"),
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

describe("capture schemas — 领域与原文边界", () => {
  it("五个领域全部通过，非法领域被拒绝", () => {
    for (const domain of CAPTURE_DOMAINS) {
      const parsed = createCaptureSchema.safeParse({
        clientCaptureId: randomUUID(),
        rawText: "原文",
        domain,
      });
      expect(parsed.success, `domain=${domain}`).toBe(true);
    }
    const invalid = createCaptureSchema.safeParse({
      clientCaptureId: randomUUID(),
      rawText: "原文",
      domain: "HEALTH",
    });
    expect(invalid.success).toBe(false);
  });

  it("clientCaptureId 必须是 UUID，rawText 1–5000 且不 trim", () => {
    const base = { clientCaptureId: randomUUID(), domain: "WORK" as const };
    expect(createCaptureSchema.safeParse({ ...base, clientCaptureId: "not-uuid", rawText: "x" }).success).toBe(false);
    expect(createCaptureSchema.safeParse({ ...base, rawText: "" }).success).toBe(false);
    expect(createCaptureSchema.safeParse({ ...base, rawText: "a".repeat(5001) }).success).toBe(false);
    const exact = createCaptureSchema.parse({ ...base, rawText: "a".repeat(5000) });
    expect(exact.rawText).toHaveLength(5000);
    const spaced = createCaptureSchema.parse({ ...base, rawText: "  开头\n中间  结尾\t" });
    expect(spaced.rawText).toBe("  开头\n中间  结尾\t");
  });

  it("分页 pageSize 上限 100（沿用统一 paginationFields）", () => {
    expect(listCapturesQuerySchema.safeParse({ page: 1, pageSize: 100 }).success).toBe(true);
    expect(listCapturesQuerySchema.safeParse({ page: 1, pageSize: 101 }).success).toBe(false);
  });
});

describe("captureService — 幂等与原文", () => {
  it("同 clientCaptureId 连续两次：DB 只有一行，第二次 created=false", async () => {
    const clientCaptureId = randomUUID();
    const rawText = "  原始文本\n第二行  不改一字  ";
    const first = await captureService.create({ clientCaptureId, rawText, domain: "WORK" }, ctx);
    const second = await captureService.create({ clientCaptureId, rawText, domain: "FITNESS" }, ctx);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(first.capture.id).toBe(second.capture.id);
    expect(second.capture.domain).toBe("WORK");
    expect(second.capture.rawText).toBe(rawText);
    expect(await db.prisma.quickCapture.count({ where: { clientCaptureId } })).toBe(1);
  });

  it("并发 Promise.all 同 clientCaptureId：唯一索引兜底，仍只有一行", async () => {
    const clientCaptureId = randomUUID();
    const input = { clientCaptureId, rawText: "并发原文", domain: "LEARNING" as const };
    const results = await Promise.all([
      captureService.create(input, ctx),
      captureService.create(input, ctx),
    ]);

    expect(results.map((result) => result.created).sort()).toEqual([false, true]);
    expect(results[0].capture.id).toBe(results[1].capture.id);
    expect(await db.prisma.quickCapture.count({ where: { clientCaptureId } })).toBe(1);
  });

  it("rawText 原样入库，PATCH 也不改写空格与换行", async () => {
    const rawText = " \t前置空格\n空行\n\n尾部空格  ";
    const created = await captureService.create(
      { clientCaptureId: randomUUID(), rawText, domain: "PERSONAL" },
      ctx,
    );
    expect(created.capture.rawText).toBe(rawText);

    const nextText = "  改后原文\n保留缩进  ";
    const updated = await captureService.update(
      created.capture.id,
      updateCaptureSchema.parse({ rawText: nextText }),
      ctx,
    );
    expect(updated.rawText).toBe(nextText);
    const stored = await db.prisma.quickCapture.findUnique({ where: { id: created.capture.id } });
    expect(stored?.rawText).toBe(nextText);
  });

  it("PATCH 归档写 archivedAt；详情含转换目标引用且不含 suggestionJson", async () => {
    const created = await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "待转换", domain: "WORK" },
      ctx,
    );
    const before = await captureService.getById(created.capture.id, "Asia/Shanghai", ctx);
    expect(before.convertedTargets).toEqual([]);
    expect(before).not.toHaveProperty("suggestionJson");

    const archived = await captureService.update(
      created.capture.id,
      updateCaptureSchema.parse({ status: "ARCHIVED" }),
      ctx,
    );
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.archivedAt).not.toBeNull();

    await db.prisma.workLog.create({
      data: { content: "转换目标", occurredAt: ctx.now, sourceCaptureId: created.capture.id },
    });
    const after = await captureService.getById(created.capture.id, "Asia/Shanghai", ctx);
    expect(after.convertedTargets).toEqual([
      { type: "WORKLOG", id: (await db.prisma.workLog.findFirstOrThrow()).id },
    ]);
  });
});

describe("T35 离线来源 — source 落库", () => {
  it("客户端可声明 PWA_OFFLINE；缺省写 WEB；IMPORT 不接受客户端指定", async () => {
    const offline = await captureService.create(
      {
        clientCaptureId: randomUUID(),
        rawText: "离线暂存后同步",
        domain: "WORK",
        source: "PWA_OFFLINE",
      },
      ctx,
    );
    expect(offline.capture.source).toBe("PWA_OFFLINE");
    const storedOffline = await db.prisma.quickCapture.findUnique({
      where: { id: offline.capture.id },
    });
    expect(storedOffline?.source).toBe("PWA_OFFLINE");

    const web = await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "在线直接保存", domain: "WORK" },
      ctx,
    );
    expect(web.capture.source).toBe("WEB");

    const rejected = createCaptureSchema.safeParse({
      clientCaptureId: randomUUID(),
      rawText: "导入来源只能服务端写入",
      domain: "WORK",
      source: "IMPORT",
    });
    expect(rejected.success).toBe(false);
  });
});

describe("captureService — 筛选与分页", () => {
  it("domain / status / q 筛选与分页正确，q 只搜 rawText", async () => {
    await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "交付会议纪要", domain: "WORK" },
      ctx,
    );
    await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "交付会议纪要二", domain: "WORK" },
      ctx,
    );
    await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "健身打卡", domain: "FITNESS", entryType: "交付笔记" },
      ctx,
    );
    await captureService.update(
      (await captureService.list({ page: 1, pageSize: 100 }, ctx)).items.find(
        (item) => item.rawText === "健身打卡",
      )!.id,
      updateCaptureSchema.parse({ status: "PENDING_TRIAGE" }),
      ctx,
    );

    const work = await captureService.list({ domain: "WORK", page: 1, pageSize: 10 }, ctx);
    expect(work.meta.total).toBeGreaterThanOrEqual(2);
    expect(work.items.every((item) => item.domain === "WORK")).toBe(true);

    const triage = await captureService.list({ status: "PENDING_TRIAGE", page: 1, pageSize: 10 }, ctx);
    expect(triage.items.every((item) => item.status === CAPTURE_STATUSES[1])).toBe(true);

    const searched = await captureService.list({ q: "交付会议纪要", page: 1, pageSize: 10 }, ctx);
    expect(searched.items.every((item) => item.rawText.includes("交付会议纪要"))).toBe(true);
    // entryType 里有「交付笔记」但 rawText 没有，不应命中。
    expect(searched.items.some((item) => item.rawText === "健身打卡")).toBe(false);

    const firstPage = await captureService.list({ page: 1, pageSize: 2 }, ctx);
    const secondPage = await captureService.list({ page: 2, pageSize: 2 }, ctx);
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.meta.pageSize).toBe(2);
    expect(firstPage.meta.total).toBe(secondPage.meta.total);
    expect(firstPage.items.map((item) => item.id)).not.toEqual(secondPage.items.map((item) => item.id));
  });
});

describe("captures routes — 未登录拒绝", () => {
  it("无 Cookie 的 GET / POST /api/captures 与 DELETE /api/captures/{id} 都返回 401 + UNAUTHENTICATED", async () => {
    const { GET, POST } = await import("@/app/api/captures/route");
    const { DELETE } = await import("@/app/api/captures/[id]/route");
    const req = new NextRequest("http://localhost:3000/api/captures", { method: "GET" });
    const postReq = new NextRequest("http://localhost:3000/api/captures", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ clientCaptureId: randomUUID(), rawText: "x", domain: "WORK" }),
    });
    const deleteReq = new NextRequest("http://localhost:3000/api/captures/any-id", {
      method: "DELETE",
      // 变更方法先过 CSRF（缺 Origin → 403），带同源 Origin 才轮到鉴权（→ 401）。
      headers: { origin: "http://localhost:3000" },
    });
    const deleteCtx = { params: Promise.resolve({ id: "any-id" }) };

    for (const response of [
      await GET(req, {}),
      await POST(postReq, {}),
      await DELETE(deleteReq, deleteCtx),
    ]) {
      expect(response.status).toBe(401);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("captureService.remove — B7 删除与来源解绑", () => {
  it("删除后记录消失，审计只记元数据、不抄一份原文", async () => {
    const marker = `QA 要删除的原文 ${randomUUID()}`;
    const created = await captureService.create(
      { clientCaptureId: randomUUID(), rawText: marker, domain: "WORK" },
      ctx,
    );

    const result = await captureService.remove(created.capture.id, ctx);
    expect(result.id).toBe(created.capture.id);
    expect(result.detached).toEqual({ tasks: 0, raidItems: 0, workLogs: 0 });

    const stored = await ctx.prisma.quickCapture.findUnique({
      where: { id: created.capture.id },
    });
    expect(stored).toBeNull();

    const audits = await ctx.prisma.auditEvent.findMany({
      where: { action: "CAPTURE_DELETED", entityId: created.capture.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.entityType).toBe("QuickCapture");
    // 用户要销毁内容，审计不能把它又抄一份。
    expect(audits[0]!.beforeJson).not.toContain(marker);
    expect(JSON.parse(audits[0]!.beforeJson ?? "{}")).toEqual({
      domain: "WORK",
      status: "DRAFT",
      detached: { tasks: 0, raidItems: 0, workLogs: 0 },
    });
  });

  it("已转换的记录删除后，派生的 WorkLog 保留但 sourceCaptureId 置空", async () => {
    const created = await captureService.create(
      { clientCaptureId: randomUUID(), rawText: "QA 删除已转换记录", domain: "WORK" },
      ctx,
    );
    const converted = await conversionService.convert(
      {
        captureId: created.capture.id,
        target: "WORKLOG",
        idempotencyKey: randomUUID(),
        payload: { content: "派生的工作日志" },
      },
      ctx,
    );

    const result = await captureService.remove(created.capture.id, ctx);
    expect(result.detached).toEqual({ tasks: 0, raidItems: 0, workLogs: 1 });

    // 业务实体不能被连带删除，只是失去来源链接。
    const log = await ctx.prisma.workLog.findUnique({ where: { id: converted.entityId } });
    expect(log).not.toBeNull();
    expect(log!.content).toBe("派生的工作日志");
    expect(log!.sourceCaptureId).toBeNull();
  });

  it("删除不存在的记录抛 404，不留审计", async () => {
    const missingId = `no_such_capture_${randomUUID()}`;
    await expect(captureService.remove(missingId, ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    const audits = await ctx.prisma.auditEvent.findMany({
      where: { action: "CAPTURE_DELETED", entityId: missingId },
    });
    expect(audits).toHaveLength(0);
  });
});
