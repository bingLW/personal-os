import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { importService } from "@/server/services/import-service";
import { buildJsonExport } from "@/server/services/export-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T37 导入：导出 → 清空 → 预览 → 应用 → 逐表比对；重复导入 409；
 * 写入中途失败整体回滚；空备份可导入。全部使用临时 SQLite。
 */
let db: TestDatabase;
let ctx: ServiceContext;
let ownerId: string;

const NOW = new Date("2026-12-06T02:03:04.000Z");
const CLIENT_CAPTURE_ID = "22222222-2222-4222-8222-222222222222";

async function wipeBusinessTables(): Promise<void> {
  await db.prisma.$transaction([
    db.prisma.exerciseSet.deleteMany(),
    db.prisma.bodyMetric.deleteMany(),
    db.prisma.studySession.deleteMany(),
    db.prisma.workoutSession.deleteMany(),
    db.prisma.exercise.deleteMany(),
    db.prisma.learningGoal.deleteMany(),
    db.prisma.workLog.deleteMany(),
    db.prisma.raidItem.deleteMany(),
    db.prisma.milestone.deleteMany(),
    db.prisma.task.deleteMany(),
    db.prisma.quickCapture.deleteMany(),
    db.prisma.project.deleteMany(),
    db.prisma.dailyReview.deleteMany(),
    db.prisma.weeklyReview.deleteMany(),
  ]);
}

async function totalBusinessRows(): Promise<number> {
  const counts = await Promise.all([
    db.prisma.project.count(),
    db.prisma.quickCapture.count(),
    db.prisma.task.count(),
    db.prisma.milestone.count(),
    db.prisma.raidItem.count(),
    db.prisma.workLog.count(),
    db.prisma.exercise.count(),
    db.prisma.workoutSession.count(),
    db.prisma.exerciseSet.count(),
    db.prisma.bodyMetric.count(),
    db.prisma.learningGoal.count(),
    db.prisma.studySession.count(),
    db.prisma.dailyReview.count(),
    db.prisma.weeklyReview.count(),
  ]);
  return counts.reduce((sum, value) => sum + value, 0);
}

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({ prisma: db.prisma, timeZone: "Asia/Shanghai", now: NOW });

  const owner = await db.prisma.ownerAccount.create({
    data: {
      email: "import-test@example.com",
      passwordHash: "hash-kept",
      displayName: "导入测试",
      timezone: "Asia/Shanghai",
    },
  });
  ownerId = owner.id;

  const project = await db.prisma.project.create({
    data: { name: "导入项目", phase: "DELIVERY", status: "ON_TRACK" },
  });
  const capture = await db.prisma.quickCapture.create({
    data: {
      clientCaptureId: CLIENT_CAPTURE_ID,
      rawText: "离线记录原文",
      domain: "WORK",
      occurredAt: NOW,
      source: "PWA_OFFLINE",
      status: "CONFIRMED",
      projectId: project.id,
    },
  });
  const parent = await db.prisma.task.create({
    data: {
      projectId: project.id,
      title: "父任务",
      status: "IN_PROGRESS",
      priority: "HIGH",
      tagsJson: '["导入"]',
      sourceCaptureId: capture.id,
    },
  });
  await db.prisma.task.create({
    data: { projectId: project.id, parentTaskId: parent.id, title: "子任务" },
  });
  await db.prisma.milestone.create({
    data: { projectId: project.id, name: "导入里程碑", status: "NOT_STARTED" },
  });
  await db.prisma.raidItem.create({
    data: {
      projectId: project.id,
      type: "RISK",
      title: "导入风险",
      severity: "MEDIUM",
      likelihood: "LOW",
      status: "OPEN",
      relatedTaskId: parent.id,
    },
  });
  await db.prisma.workLog.create({
    data: { projectId: project.id, occurredAt: NOW, category: "MEETING", content: "导入日志" },
  });
  const exercise = await db.prisma.exercise.create({ data: { name: "硬拉" } });
  const session = await db.prisma.workoutSession.create({
    data: { workoutType: "STRENGTH", occurredAt: NOW, durationMinutes: 40 },
  });
  await db.prisma.exerciseSet.create({
    data: {
      sessionId: session.id,
      exerciseId: exercise.id,
      exerciseNameSnapshot: "硬拉",
      setOrder: 1,
      weight: 80,
      weightUnit: "kg",
      reps: 5,
    },
  });
  await db.prisma.bodyMetric.create({
    data: { metricType: "WEIGHT", value: 71, unit: "kg", measuredAt: NOW },
  });
  const goal = await db.prisma.learningGoal.create({
    data: { title: "导入学习目标", subject: "英语", status: "IN_PROGRESS" },
  });
  await db.prisma.studySession.create({
    data: {
      goalId: goal.id,
      occurredAt: NOW,
      durationMinutes: 25,
      content: "精听",
      resource: "播客第 9 集",
    },
  });
  await db.prisma.dailyReview.create({
    data: { localDate: "2026-12-05", timezone: "Asia/Shanghai", finalText: "导入日复盘" },
  });
  await db.prisma.weeklyReview.create({
    data: {
      weekStartLocalDate: "2026-12-01",
      timezone: "Asia/Shanghai",
      factsJson: '{"tasks":2}',
      finalText: "导入周复盘",
    },
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

/** 导出对象含 Date；经由 HTTP/文件传输后是 ISO 字符串，这里显式模拟这一程。 */
async function exportAsTransferPayload(): Promise<unknown> {
  return JSON.parse(JSON.stringify(await buildJsonExport(ownerId, ctx))) as unknown;
}

describe("导入 → 导出往返", () => {
  it("预览 → 应用 → 逐表计数与关系一致；重复导入返回 409", async () => {
    const backup = await exportAsTransferPayload();

    const beforeWipe = await importService.preview(backup, ctx);
    expect(beforeWipe.valid).toBe(true);
    expect(beforeWipe.existing.totalBusinessRows).toBe(15);

    await wipeBusinessTables();
    expect(await totalBusinessRows()).toBe(0);

    const preview = await importService.preview(backup, ctx);
    expect(preview.valid).toBe(true);
    expect(preview.existing.totalBusinessRows).toBe(0);
    expect(preview.counts).toMatchObject({
      projects: 1,
      quickCaptures: 1,
      tasks: 2,
      milestones: 1,
      raidItems: 1,
      workLogs: 1,
      exercises: 1,
      workoutSessions: 1,
      exerciseSets: 1,
      bodyMetrics: 1,
      learningGoals: 1,
      studySessions: 1,
      dailyReviews: 1,
      weeklyReviews: 1,
    });
    expect(preview.warnings).toEqual(["owner 账号信息不导入，当前账户保持不变。"]);

    const result = await importService.apply(backup, ctx);
    expect(result.total).toBe(15);
    expect(await totalBusinessRows()).toBe(15);

    const tasks = await db.prisma.task.findMany({ orderBy: { title: "asc" } });
    expect(tasks).toHaveLength(2);
    const parent = tasks.find((task) => task.title === "父任务");
    const child = tasks.find((task) => task.title === "子任务");
    expect(parent?.tagsJson).toBe('["导入"]');
    expect(child?.parentTaskId).toBe(parent?.id);

    const capture = await db.prisma.quickCapture.findFirstOrThrow();
    expect(capture.clientCaptureId).toBe(CLIENT_CAPTURE_ID);
    expect(capture.source).toBe("PWA_OFFLINE");
    expect(capture.projectId).toBe((await db.prisma.project.findFirstOrThrow()).id);

    const set = await db.prisma.exerciseSet.findFirstOrThrow();
    expect(set.weight).toBe(80);
    expect(set.weightUnit).toBe("kg");
    expect(set.sessionId).toBe((await db.prisma.workoutSession.findFirstOrThrow()).id);

    const study = await db.prisma.studySession.findFirstOrThrow();
    expect(study.resource).toBe("播客第 9 集");

    // owner 保持原样，不会被备份里的 owner 覆盖。
    const owner = await db.prisma.ownerAccount.findUniqueOrThrow({ where: { id: ownerId } });
    expect(owner.email).toBe("import-test@example.com");
    expect(await db.prisma.ownerAccount.count()).toBe(1);

    const audit = await db.prisma.auditEvent.findFirst({ where: { action: "DATA_IMPORTED" } });
    expect(audit?.entityType).toBe("Database");
    expect(audit?.afterJson).toBe(JSON.stringify(result.counts));
    expect(audit?.afterJson).not.toContain("离线记录原文");

    await expect(importService.apply(backup, ctx)).rejects.toMatchObject({
      code: "CONFLICT",
      message: "仅支持导入到空库；请先备份并清空数据",
    });
    expect(await totalBusinessRows()).toBe(15);
  });
});

describe("写入中途失败 — 单事务回滚", () => {
  it("exerciseSet 写入抛错后，之前已写入的表全部回滚", async () => {
    await wipeBusinessTables();
    const backup = await exportAsTransferPayload();

    const failingPrisma = new Proxy(db.prisma, {
      get(target, prop, receiver) {
        if (prop === "$transaction") {
          return (fn: (tx: unknown) => Promise<unknown>) =>
            target.$transaction((tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, innerProp) {
                    if (innerProp === "exerciseSet") {
                      const delegate = Reflect.get(inner, innerProp) as { count: () => unknown };
                      return {
                        count: () => delegate.count(),
                        createMany: async (): Promise<void> => {
                          throw new Error("注入的写入失败");
                        },
                      };
                    }
                    const value = Reflect.get(inner, innerProp);
                    return typeof value === "function" ? value.bind(inner) : value;
                  },
                }),
              ),
            );
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as unknown as typeof db.prisma;

    const failingCtx = createServiceContext({
      prisma: failingPrisma,
      timeZone: "Asia/Shanghai",
      now: NOW,
    });

    const auditsBefore = await db.prisma.auditEvent.count({
      where: { action: "DATA_IMPORTED" },
    });
    await expect(importService.apply(backup, failingCtx)).rejects.toThrow("注入的写入失败");
    expect(await totalBusinessRows()).toBe(0);
    expect(await db.prisma.auditEvent.count({ where: { action: "DATA_IMPORTED" } })).toBe(
      auditsBefore,
    );
  });
});

describe("空备份与未登录", () => {
  it("空备份预览有效、应用计数为 0", async () => {
    await wipeBusinessTables();
    const backup = await exportAsTransferPayload();
    const preview = await importService.preview(backup, ctx);
    expect(preview.valid).toBe(true);
    expect(preview.existing.totalBusinessRows).toBe(0);

    const result = await importService.apply(backup, ctx);
    expect(result.total).toBe(0);
    expect(await totalBusinessRows()).toBe(0);
  });

  it("POST /api/import/preview 未登录返回 401", async () => {
    const { POST } = await import("@/app/api/import/preview/route");
    const request = new NextRequest("http://localhost:3000/api/import/preview", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ format: "personal-os-export" }),
    });
    const response = await POST(request, {});
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });

  it("非空库的导入错误码是 CONFLICT（AppError 状态 409）", () => {
    expect(AppError.conflict("仅支持导入到空库").status).toBe(409);
  });
});
