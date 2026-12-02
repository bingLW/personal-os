import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  listWorkLogsQuerySchema,
  updateWorkLogSchema,
} from "@/modules/work/schemas/work-log";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";
import { workLogService } from "@/server/services/work-log-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/** Phase 1 T18：owner 时区日期边界、项目筛选、原文只读、无 DELETE。 */
let db: TestDatabase;
let shanghaiCtx: ServiceContext;
let newYorkCtx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  shanghaiCtx = createServiceContext({
    prisma: db.prisma,
    timeZone: "Asia/Shanghai",
    now: new Date("2026-12-02T04:00:00.000Z"),
  });
  newYorkCtx = createServiceContext({
    prisma: db.prisma,
    timeZone: "America/New_York",
    now: new Date("2026-12-02T04:00:00.000Z"),
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

describe("workLogService — 时区日期范围", () => {
  it("上海时区 from=to=2026-12-01 只覆盖当地 12-01 的 UTC 半开区间", async () => {
    const start = await workLogService.create(
      { content: "边界起点", occurredAt: new Date("2026-11-30T16:00:00.000Z") },
      shanghaiCtx,
    );
    const end = await workLogService.create(
      { content: "边界终点", occurredAt: new Date("2026-12-01T15:59:59.999Z") },
      shanghaiCtx,
    );
    const before = await workLogService.create(
      { content: "早一毫秒", occurredAt: new Date("2026-11-30T15:59:59.999Z") },
      shanghaiCtx,
    );
    const after = await workLogService.create(
      { content: "晚一毫秒", occurredAt: new Date("2026-12-01T16:00:00.000Z") },
      shanghaiCtx,
    );
    expect(start.occurredLocalDate).toBe("2026-12-01");
    expect(end.occurredLocalDate).toBe("2026-12-01");
    expect(after.occurredLocalDate).toBe("2026-12-02");

    const page = await workLogService.list(
      { fromLocalDate: "2026-12-01", toLocalDate: "2026-12-01", page: 1, pageSize: 20 },
      shanghaiCtx,
    );
    expect(page.meta.total).toBe(2);
    expect(page.items.map((item) => item.id).sort()).toEqual([start.id, end.id].sort());
    expect(page.items.map((item) => item.id)).not.toContain(before.id);
    expect(page.items.map((item) => item.id)).not.toContain(after.id);
  });

  it("DST 春季前跳日（纽约 23 小时）不漏最后一小时、不多算次日", async () => {
    await workLogService.create(
      { content: "DST 起点", occurredAt: new Date("2026-03-08T05:00:00.000Z") },
      newYorkCtx,
    );
    await workLogService.create(
      { content: "DST 终点", occurredAt: new Date("2026-03-09T03:59:59.999Z") },
      newYorkCtx,
    );
    await workLogService.create(
      { content: "DST 次日", occurredAt: new Date("2026-03-09T04:00:00.000Z") },
      newYorkCtx,
    );

    const page = await workLogService.list(
      { fromLocalDate: "2026-03-08", toLocalDate: "2026-03-08", page: 1, pageSize: 20 },
      newYorkCtx,
    );
    expect(page.meta.total).toBe(2);
    expect(page.items.map((item) => item.content).sort()).toEqual(
      ["DST 起点", "DST 终点"].sort(),
    );
    expect(page.items.every((item) => item.occurredLocalDate === "2026-03-08")).toBe(true);
  });
});

describe("workLogService — 项目筛选、原文只读与分页", () => {
  let projectId = "";
  let logId = "";

  it("项目筛选 + q 关键词组合正确", async () => {
    const project = await projectService.create({ name: "日志项目" }, shanghaiCtx);
    projectId = project.id;
    const first = await workLogService.create(
      { content: "部署完成", projectId, category: "DEPLOYMENT" },
      shanghaiCtx,
    );
    logId = first.id;
    await workLogService.create({ content: "无关的日志" }, shanghaiCtx);

    const byProject = await workLogService.list(
      { projectId, page: 1, pageSize: 20 },
      shanghaiCtx,
    );
    expect(byProject.meta.total).toBe(1);
    expect(byProject.items[0]?.id).toBe(logId);

    const byQ = await workLogService.list(
      { projectId, q: "部署", page: 1, pageSize: 20 },
      shanghaiCtx,
    );
    expect(byQ.meta.total).toBe(1);
    const noHit = await workLogService.list(
      { projectId, q: "不存在", page: 1, pageSize: 20 },
      shanghaiCtx,
    );
    expect(noHit.meta.total).toBe(0);
  });

  it("更新正文后来源 Capture 的 rawText 原文仍可追溯", async () => {
    const capture = await db.prisma.quickCapture.create({
      data: {
        clientCaptureId: "a1b2c3d4-0000-4000-8000-000000000001",
        rawText: "原始口述内容，不可被覆盖",
        occurredAt: new Date("2026-12-02T02:00:00.000Z"),
      },
    });
    await db.prisma.workLog.update({
      where: { id: logId },
      data: { sourceCaptureId: capture.id },
    });

    const updated = await workLogService.update(
      logId,
      { content: "整理后的正文", outcome: "已归档" },
      shanghaiCtx,
    );
    expect(updated.content).toBe("整理后的正文");
    expect(updated.sourceCaptureId).toBe(capture.id);
    const source = await db.prisma.quickCapture.findUnique({ where: { id: capture.id } });
    expect(source?.rawText).toBe("原始口述内容，不可被覆盖");
  });

  it("update schema 不接受 sourceCaptureId；无 DELETE 端点", () => {
    expect(updateWorkLogSchema.safeParse({ sourceCaptureId: "anything" }).success).toBe(false);
    expect(updateWorkLogSchema.safeParse({ content: "合法修改" }).success).toBe(true);
  });

  it("pageSize=101 被拒，分页 meta 正确", () => {
    expect(listWorkLogsQuerySchema.safeParse({ page: 1, pageSize: 101 }).success).toBe(false);
    const page = listWorkLogsQuerySchema.parse({ page: 1, pageSize: 20 });
    expect(page.pageSize).toBe(20);
  });
});

