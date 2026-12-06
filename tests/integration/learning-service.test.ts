import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  changeLearningGoalStatusSchema,
  createLearningGoalSchema,
  createStudySessionSchema,
  updateLearningGoalSchema,
  updateStudySessionSchema,
  type LearningGoalStatus,
} from "@/modules/learning/schemas";
import { learningGoalService } from "@/server/services/learning-goal-service";
import { studySessionService } from "@/server/services/study-session-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 2 T27：学习服务与 API（phase2-design.md §3.2 / §7）。
 *
 * 覆盖：目标默认状态与日期换算、状态机与审计、累计统计、学习记录增删改、
 * 外键 → 400、筛选分页、审计隔离、未登录 401。全部用临时 SQLite 库。
 */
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

async function newGoal(
  title: string = `目标-${randomUUID()}`,
  subject = "语言",
  extra: { startLocalDate?: string; targetLocalDate?: string } = {},
) {
  return learningGoalService.create(
    createLearningGoalSchema.parse({ title, subject, ...extra }),
    ctx,
  );
}

async function changeStatus(id: string, status: LearningGoalStatus) {
  return learningGoalService.changeStatus(
    id,
    changeLearningGoalStatusSchema.parse({ status }),
    ctx,
  );
}

async function newSession(
  goalId: string | undefined,
  durationMinutes: number,
  occurredLocalDate = "2026-12-03",
  content = "学习内容",
) {
  return studySessionService.create(
    createStudySessionSchema.parse({
      ...(goalId === undefined ? {} : { goalId }),
      occurredLocalDate,
      durationMinutes,
      content,
    }),
    ctx,
  );
}

async function auditCountFor(goalId: string): Promise<number> {
  return db.prisma.auditEvent.count({
    where: { action: "LEARNING_GOAL_STATUS_CHANGED", entityId: goalId },
  });
}

function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(AppError);
  const details = (error as AppError).details as
    | { fieldErrors?: Record<string, string[]> }
    | undefined;
  return details?.fieldErrors ?? {};
}

describe("learning schemas — 必填、状态入口与边界", () => {
  it("目标：title / subject 必填；create / update 都不接受 status", () => {
    expect(createLearningGoalSchema.safeParse({ title: "只有标题" }).success).toBe(false);
    expect(createLearningGoalSchema.safeParse({ subject: "只有主题" }).success).toBe(false);
    expect(createLearningGoalSchema.safeParse({ title: "t", subject: "s" }).success).toBe(true);
    // status 只能走 /status，create 里出现即被 strict 拒绝
    expect(
      createLearningGoalSchema.safeParse({ title: "t", subject: "s", status: "DONE" }).success,
    ).toBe(false);
    expect(updateLearningGoalSchema.safeParse({ description: "x" }).success).toBe(true);
    expect(updateLearningGoalSchema.safeParse({ status: "DONE" }).success).toBe(false);
    expect(updateLearningGoalSchema.safeParse({}).success).toBe(false);
  });

  it("学习记录：时长 1–1440、content 必填、未知字段被拒", () => {
    const base = { occurredLocalDate: "2026-12-03", content: "阅读" };
    expect(createStudySessionSchema.safeParse({ ...base, durationMinutes: 30 }).success).toBe(true);
    expect(createStudySessionSchema.safeParse(base).success).toBe(false);
    expect(createStudySessionSchema.safeParse({ ...base, durationMinutes: 0 }).success).toBe(false);
    expect(createStudySessionSchema.safeParse({ ...base, durationMinutes: 1441 }).success).toBe(
      false,
    );
    expect(createStudySessionSchema.safeParse({ ...base, durationMinutes: 30, content: "" }).success).toBe(
      false,
    );
    expect(
      createStudySessionSchema.safeParse({ ...base, durationMinutes: 30, foo: 1 }).success,
    ).toBe(false);
  });
});

describe("learningGoalService.create — 默认状态与日期换算", () => {
  it("默认 NOT_STARTED；日期落到当日 23:59:59.999（owner 时区）并可回算", async () => {
    const goal = await newGoal("学英语", "语言", {
      startLocalDate: "2026-12-01",
      targetLocalDate: "2026-12-31",
    });

    expect(goal.status).toBe("NOT_STARTED");
    expect(goal.startAt).toBe("2026-12-01T15:59:59.999Z");
    expect(goal.startLocalDate).toBe("2026-12-01");
    expect(goal.targetAt).toBe("2026-12-31T15:59:59.999Z");
    expect(goal.targetLocalDate).toBe("2026-12-31");
    expect(goal.studyCount).toBe(0);
    expect(goal.totalMinutes).toBe(0);
  });

  it("换时区：当地 12-01 → UTC 12-02T04:59:59.999Z，DTO localDate 仍是 12-01", async () => {
    const ctxNewYork = createServiceContext({
      prisma: db.prisma,
      timeZone: "America/New_York",
      now: ctx.now,
    });
    const goal = await learningGoalService.create(
      createLearningGoalSchema.parse({
        title: `NY-${randomUUID()}`,
        subject: "语言",
        targetLocalDate: "2026-12-01",
      }),
      ctxNewYork,
    );
    expect(goal.targetAt).toBe("2026-12-02T04:59:59.999Z");
    expect(goal.targetLocalDate).toBe("2026-12-01");
  });
});

describe("learningGoalService.changeStatus — 状态机与审计", () => {
  it("合法迁移全部通过，每次写一条 LEARNING_GOAL_STATUS_CHANGED", async () => {
    const goal = await newGoal();
    const path: LearningGoalStatus[] = [
      "IN_PROGRESS",
      "PAUSED",
      "IN_PROGRESS",
      "DONE",
      "ARCHIVED",
    ];

    let latest = goal;
    for (const status of path) {
      latest = await changeStatus(goal.id, status);
      expect(latest.status).toBe(status);
    }

    const audits = await db.prisma.auditEvent.findMany({
      where: { action: "LEARNING_GOAL_STATUS_CHANGED", entityId: goal.id },
    });
    expect(audits).toHaveLength(path.length);

    const firstEntry = audits.find(
      (audit) => JSON.parse(audit.afterJson ?? "{}").status === "IN_PROGRESS",
    );
    expect(JSON.parse(firstEntry?.beforeJson ?? "{}")).toEqual({ status: "NOT_STARTED" });
    expect(JSON.parse(firstEntry?.afterJson ?? "{}")).toEqual({ status: "IN_PROGRESS" });
  });

  it("DONE → IN_PROGRESS 与同状态迁移都 400，且不新增审计", async () => {
    const goal = await newGoal();
    await changeStatus(goal.id, "IN_PROGRESS");
    await changeStatus(goal.id, "DONE");
    const before = await auditCountFor(goal.id);

    await expect(changeStatus(goal.id, "IN_PROGRESS")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      status: 400,
    });
    await expect(changeStatus(goal.id, "DONE")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      status: 400,
    });

    expect(await auditCountFor(goal.id)).toBe(before);

    // DONE → ARCHIVED 仍然合法
    const archived = await changeStatus(goal.id, "ARCHIVED");
    expect(archived.status).toBe("ARCHIVED");
  });

  it("ARCHIVED 是终态：再迁移 400", async () => {
    const goal = await newGoal();
    await changeStatus(goal.id, "ARCHIVED");
    await expect(changeStatus(goal.id, "IN_PROGRESS")).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      status: 400,
    });
  });

  it("归档只改 status、不硬删；重复归档幂等且不重复写审计", async () => {
    const goal = await newGoal();

    const first = await learningGoalService.archive(goal.id, ctx);
    expect(first.status).toBe("ARCHIVED");
    const count = await auditCountFor(goal.id);

    const second = await learningGoalService.archive(goal.id, ctx);
    expect(second.status).toBe("ARCHIVED");
    expect(await auditCountFor(goal.id)).toBe(count);

    expect(await db.prisma.learningGoal.findUnique({ where: { id: goal.id } })).not.toBeNull();
  });
});

describe("累计统计 — studyCount / totalMinutes", () => {
  it("记学习 30 分钟 → 目标 totalMinutes 累加、studyCount +1（详情与列表一致）", async () => {
    const goal = await newGoal();

    const first = await newSession(goal.id, 30, "2026-12-03", "阅读");
    expect(first.goalTitle).toBe(goal.title);

    let detail = await learningGoalService.getById(goal.id, ctx);
    expect(detail.studyCount).toBe(1);
    expect(detail.totalMinutes).toBe(30);

    await newSession(goal.id, 45, "2026-12-04", "听力");
    detail = await learningGoalService.getById(goal.id, ctx);
    expect(detail.studyCount).toBe(2);
    expect(detail.totalMinutes).toBe(75);

    const list = await learningGoalService.list({ q: goal.title, page: 1, pageSize: 10 }, ctx);
    const row = list.items.find((item) => item.id === goal.id);
    expect(row?.studyCount).toBe(2);
    expect(row?.totalMinutes).toBe(75);
  });

  it("删除学习记录后累计同步减少", async () => {
    const goal = await newGoal();
    const first = await newSession(goal.id, 30);
    await newSession(goal.id, 20);

    await studySessionService.remove(first.id, ctx);

    const detail = await learningGoalService.getById(goal.id, ctx);
    expect(detail.studyCount).toBe(1);
    expect(detail.totalMinutes).toBe(20);
    expect(await db.prisma.studySession.findUnique({ where: { id: first.id } })).toBeNull();
  });
});

describe("studySessionService — 外键映射、筛选与更新", () => {
  it("goalId 指向不存在的目标 → 400 字段错误（创建与更新都如此）", async () => {
    const missing = randomUUID();

    const createError = await studySessionService
      .create(
        createStudySessionSchema.parse({
          goalId: missing,
          occurredLocalDate: "2026-12-03",
          durationMinutes: 30,
          content: "x",
        }),
        ctx,
      )
      .catch((caught: unknown) => caught);

    expect(createError).toBeInstanceOf(AppError);
    expect((createError as AppError).status).toBe(400);
    expect(fieldErrorsOf(createError).goalId?.length).toBeGreaterThan(0);

    const goal = await newGoal();
    const session = await newSession(goal.id, 30);
    const updateError = await studySessionService
      .update(session.id, updateStudySessionSchema.parse({ goalId: missing }), ctx)
      .catch((caught: unknown) => caught);

    expect(updateError).toBeInstanceOf(AppError);
    expect((updateError as AppError).status).toBe(400);
    expect(fieldErrorsOf(updateError).goalId?.length).toBeGreaterThan(0);

    // 失败后原归属保持不变
    const stored = await db.prisma.studySession.findUnique({ where: { id: session.id } });
    expect(stored?.goalId).toBe(goal.id);
  });

  it("学习记录按 goalId 与日期区间筛选（左闭右开）", async () => {
    const goalA = await newGoal();
    const goalB = await newGoal();
    await newSession(goalA.id, 10, "2026-12-01");
    await newSession(goalA.id, 10, "2026-12-10");
    await newSession(goalB.id, 10, "2026-12-05");

    const byGoal = await studySessionService.list(
      { goalId: goalA.id, page: 1, pageSize: 10 },
      ctx,
    );
    expect(byGoal.meta.total).toBe(2);
    expect(byGoal.items.every((item) => item.goalId === goalA.id)).toBe(true);

    const ranged = await studySessionService.list(
      {
        goalId: goalA.id,
        fromLocalDate: "2026-12-05",
        toLocalDate: "2026-12-15",
        page: 1,
        pageSize: 10,
      },
      ctx,
    );
    expect(ranged.meta.total).toBe(1);
    expect(ranged.items[0]!.occurredLocalDate).toBe("2026-12-10");
  });

  it("更新学习记录改内容 / 时长 / 日期；goalId=null 解除归属", async () => {
    const goal = await newGoal();
    const session = await newSession(goal.id, 20, "2026-12-05", "初稿");

    const updated = await studySessionService.update(
      session.id,
      updateStudySessionSchema.parse({
        content: "改后",
        durationMinutes: 50,
        occurredLocalDate: "2026-12-06",
      }),
      ctx,
    );
    expect(updated.content).toBe("改后");
    expect(updated.durationMinutes).toBe(50);
    expect(updated.occurredLocalDate).toBe("2026-12-06");
    expect((await learningGoalService.getById(goal.id, ctx)).totalMinutes).toBe(50);

    const detached = await studySessionService.update(
      session.id,
      updateStudySessionSchema.parse({ goalId: null }),
      ctx,
    );
    expect(detached.goalId).toBeNull();
    expect(detached.goalTitle).toBeNull();

    const afterDetach = await learningGoalService.getById(goal.id, ctx);
    expect(afterDetach.studyCount).toBe(0);
    expect(afterDetach.totalMinutes).toBe(0);
  });

  it("K2：resource 创建 / 更新原样返回，DTO 与库一致", async () => {
    const goal = await newGoal();
    const created = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-03",
        durationMinutes: 30,
        content: "精听",
        resource: "  播客第 9 集  ",
      }),
      ctx,
    );
    expect(created.resource).toBe("播客第 9 集");
    expect(
      (await db.prisma.studySession.findUniqueOrThrow({ where: { id: created.id } })).resource,
    ).toBe("播客第 9 集");

    const updated = await studySessionService.update(
      created.id,
      updateStudySessionSchema.parse({ resource: "教材第 2 章" }),
      ctx,
    );
    expect(updated.resource).toBe("教材第 2 章");
    expect(
      (await db.prisma.studySession.findUniqueOrThrow({ where: { id: created.id } })).resource,
    ).toBe("教材第 2 章");

    const listed = await studySessionService.list(
      { goalId: goal.id, page: 1, pageSize: 10 },
      ctx,
    );
    expect(listed.items.find((item) => item.id === created.id)?.resource).toBe("教材第 2 章");
  });
});

describe("learningGoalService.list — 筛选与分页", () => {
  it("按 status / subject / q 筛选并分页", async () => {
    const subject = `学科-${randomUUID()}`;
    const goalA = await newGoal(`A-${randomUUID()}`, subject);
    const goalB = await newGoal(`B-${randomUUID()}`, subject);
    await changeStatus(goalB.id, "IN_PROGRESS");

    const byStatus = await learningGoalService.list(
      { status: "IN_PROGRESS", subject, page: 1, pageSize: 50 },
      ctx,
    );
    expect(byStatus.items.map((item) => item.id)).toEqual([goalB.id]);

    const byQ = await learningGoalService.list({ q: goalA.title, page: 1, pageSize: 10 }, ctx);
    expect(byQ.items.some((item) => item.id === goalA.id)).toBe(true);
    expect(byQ.items.some((item) => item.id === goalB.id)).toBe(false);

    const paged = await learningGoalService.list({ subject, page: 1, pageSize: 1 }, ctx);
    expect(paged.items).toHaveLength(1);
    expect(paged.meta.total).toBe(2);
    expect(paged.meta.totalPages).toBe(2);
  });
});

describe("审计隔离 — 只有状态变更写审计", () => {
  it("目标 / 学习记录的增删改不写审计，只有 changeStatus 写一条", async () => {
    const goal = await newGoal();
    const session = await newSession(goal.id, 15);

    await studySessionService.update(
      session.id,
      updateStudySessionSchema.parse({ content: "改" }),
      ctx,
    );
    await studySessionService.remove(session.id, ctx);
    await learningGoalService.update(
      goal.id,
      updateLearningGoalSchema.parse({ description: "说明" }),
      ctx,
    );

    expect(await db.prisma.auditEvent.count({ where: { entityId: goal.id } })).toBe(0);
    expect(await db.prisma.auditEvent.count({ where: { entityId: session.id } })).toBe(0);

    await changeStatus(goal.id, "IN_PROGRESS");

    const audits = await db.prisma.auditEvent.findMany({
      where: { action: "LEARNING_GOAL_STATUS_CHANGED", entityId: goal.id },
    });
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]!.beforeJson ?? "{}")).toEqual({ status: "NOT_STARTED" });
    expect(JSON.parse(audits[0]!.afterJson ?? "{}")).toEqual({ status: "IN_PROGRESS" });
  });
});

describe("不存在资源 — 404", () => {
  it("目标详情与学习记录删除：不存在 → 404", async () => {
    await expect(learningGoalService.getById(randomUUID(), ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
    await expect(studySessionService.remove(randomUUID(), ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });
});

describe("learning routes — 未登录拒绝", () => {
  it("六条路由（10 个端点）未登录都返回 401 + UNAUTHENTICATED", async () => {
    const goals = await import("@/app/api/learning/goals/route");
    const goalItem = await import("@/app/api/learning/goals/[id]/route");
    const status = await import("@/app/api/learning/goals/[id]/status/route");
    const archive = await import("@/app/api/learning/goals/[id]/archive/route");
    const sessions = await import("@/app/api/learning/sessions/route");
    const sessionItem = await import("@/app/api/learning/sessions/[id]/route");

    const base = "http://localhost:3000";
    const get = (path: string) => new NextRequest(`${base}${path}`, { method: "GET" });
    const write = (path: string, method: string, body?: unknown) =>
      new NextRequest(`${base}${path}`, {
        method,
        headers: { "content-type": "application/json", origin: base },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    const emptyCtx = {};
    const idCtx = { params: Promise.resolve({ id: "any-id" }) };

    const responses = await Promise.all([
      goals.GET(get("/api/learning/goals"), emptyCtx),
      goals.POST(
        write("/api/learning/goals", "POST", { title: "t", subject: "s" }),
        emptyCtx,
      ),
      goalItem.GET(get("/api/learning/goals/any-id"), idCtx),
      goalItem.PATCH(write("/api/learning/goals/any-id", "PATCH", { title: "t" }), idCtx),
      status.POST(write("/api/learning/goals/any-id/status", "POST", { status: "IN_PROGRESS" }), idCtx),
      archive.POST(write("/api/learning/goals/any-id/archive", "POST"), idCtx),
      sessions.GET(get("/api/learning/sessions"), emptyCtx),
      sessions.POST(
        write("/api/learning/sessions", "POST", {
          occurredLocalDate: "2026-12-03",
          durationMinutes: 30,
          content: "x",
        }),
        emptyCtx,
      ),
      sessionItem.PATCH(
        write("/api/learning/sessions/any-id", "PATCH", { durationMinutes: 20 }),
        idCtx,
      ),
      sessionItem.DELETE(write("/api/learning/sessions/any-id", "DELETE"), idCtx),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe("UNAUTHENTICATED");
    }
  });
});
