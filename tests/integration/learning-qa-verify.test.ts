import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { AUDIT_ACTIONS } from "@/server/audit/audit-service";
import { AppError } from "@/lib/errors/app-error";
import type { LearningGoalStatus } from "@/modules/learning/schemas";
import {
  createLearningGoalSchema,
  createStudySessionSchema,
  listLearningGoalsQuerySchema,
  updateLearningGoalSchema,
} from "@/modules/learning/schemas";
import { learningGoalService } from "@/server/services/learning-goal-service";
import { studySessionService } from "@/server/services/study-session-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T27 学习服务与 API —— 独立验证套件（长期回归用例，不是一次性脚本）。
 *
 * 与 `learning-service.test.ts` 的分工：那一份覆盖主链路（默认状态、必填、累计、外键、
 * 401、日期区间），这一份专门守**容易静默回归**的语义，二者刻意不重复：
 * ① **九条合法迁移逐条**核对审计 before/after，且每次恰好 +1 条；
 * ② 同状态 / 终态迁移 → 400 且 `audit_event` **零新增**（防"刷审计"）；
 * ③ 归档只改 status、不硬删目标与记录，重复归档幂等且不重复写审计；
 * ④ `AUDIT_ACTIONS` **精确 16 条**的契约（配合 project-service 的长度断言）；
 * ⑤ 时区跨日（America/New_York → 次日 04:59:59.999Z，DTO 回算不偏移）；
 * ⑥ 分页上限与 meta；⑦ **累计统计无 N+1**（用计数代理数 Prisma model 调用）。
 *
 * 隔离：与 `learning-service.test.ts` 一样用 `createTestDatabase()`（`/tmp` 下的临时
 * SQLite + `prisma migrate deploy`），**绝不连 `~/.personal-os-data/personal-os.db`**；
 * 临时目录在 `afterAll` 整体删除。
 */
let db: TestDatabase;
let ctxSh: ServiceContext;
let ctxNy: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  const now = new Date("2026-12-03T02:00:00.000Z");
  ctxSh = createServiceContext({ prisma: db.prisma, timeZone: "Asia/Shanghai", now });
  ctxNy = createServiceContext({ prisma: db.prisma, timeZone: "America/New_York", now });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(AppError);
  const details = (error as AppError).details as
    { fieldErrors?: Record<string, string[]> } | undefined;
  return details?.fieldErrors ?? {};
}

async function auditCount(): Promise<number> {
  return db.prisma.auditEvent.count();
}

async function latestAudit(): Promise<{
  beforeJson: string | null;
  afterJson: string | null;
  action: string;
}> {
  const rows = await db.prisma.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 1 });
  const row = rows[0];
  expect(row).toBeDefined();
  return { beforeJson: row!.beforeJson, afterJson: row!.afterJson, action: row!.action };
}

const goalInput = (title: string) => createLearningGoalSchema.parse({ title, subject: "英语" });

/**
 * 计数代理：统计一次调用里 Prisma 上发生了多少个 model 操作。
 * 只用于本用例，验证 `list` 的聚合统计不随目标数量增长（无 N+1）。
 */
function countingClient(base: PrismaClient): { proxy: PrismaClient; calls: string[] } {
  const calls: string[] = [];
  const wrapModel = (name: string, model: Record<string | symbol, unknown>) =>
    new Proxy(model, {
      get(target, opKey) {
        const op = target[opKey];
        if (typeof op !== "function") {
          return op;
        }
        // 必须**同步**返回 PrismaPromise：`$transaction([...])` 只接受 PrismaPromise，
        // 包成 async 函数会变成普通 Promise 而报错。这里只记调用、不改返回值。
        return (...args: unknown[]) => {
          calls.push(`${name}.${String(opKey)}`);
          return (op as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });

  const proxy = new Proxy(base as unknown as Record<string | symbol, unknown>, {
    get(target, key) {
      const value = target[key];
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        return wrapModel(String(key), value as Record<string | symbol, unknown>);
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as PrismaClient;

  return { proxy, calls };
}

describe("§7-1 建目标默认状态与必填", () => {
  it("新建目标默认未开始，累计统计为 0", async () => {
    const created = await learningGoalService.create(
      createLearningGoalSchema.parse({
        title: "雅思口语",
        subject: "英语",
        description: "目标 7 分",
        targetLocalDate: "2027-03-01",
      }),
      ctxSh,
    );
    expect(created.status).toBe("NOT_STARTED");
    expect(created.studyCount).toBe(0);
    expect(created.totalMinutes).toBe(0);
    expect(created.targetAt).toBe("2027-03-01T15:59:59.999Z");
    expect(created.targetLocalDate).toBe("2027-03-01");

    const row = await db.prisma.learningGoal.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.status).toBe("NOT_STARTED");
  });

  it("标题 / 学科缺失或只有空白 → schema 拒绝（400 前置）", () => {
    expect(createLearningGoalSchema.safeParse({ subject: "英语" }).success).toBe(false);
    expect(createLearningGoalSchema.safeParse({ title: "只有标题" }).success).toBe(false);
    expect(createLearningGoalSchema.safeParse({ title: "   ", subject: "英语" }).success).toBe(
      false,
    );
    expect(createLearningGoalSchema.safeParse({ title: "正常", subject: "英语" }).success).toBe(
      true,
    );
  });
});

describe("§7-2 状态机 9 条合法迁移 + 非法路径", () => {
  const legal: ReadonlyArray<readonly [LearningGoalStatus, LearningGoalStatus]> = [
    ["NOT_STARTED", "IN_PROGRESS"],
    ["NOT_STARTED", "PAUSED"],
    ["NOT_STARTED", "ARCHIVED"],
    ["IN_PROGRESS", "PAUSED"],
    ["IN_PROGRESS", "DONE"],
    ["IN_PROGRESS", "ARCHIVED"],
    ["PAUSED", "IN_PROGRESS"],
    ["PAUSED", "ARCHIVED"],
    ["DONE", "ARCHIVED"],
  ];

  it("九条合法迁移各写一条审计且 before/after 正确，状态同步落库", async () => {
    for (const [from, to] of legal) {
      const goal = await learningGoalService.create(goalInput(`迁移-${from}-${to}`), ctxSh);
      // 先用合法路径到达 from 状态（PAUSED 与 DONE 都从 IN_PROGRESS 分叉，不能串行）
      if (from !== "NOT_STARTED") {
        await learningGoalService.changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh);
        if (from === "PAUSED") {
          await learningGoalService.changeStatus(goal.id, { status: "PAUSED" }, ctxSh);
        }
        if (from === "DONE") {
          await learningGoalService.changeStatus(goal.id, { status: "DONE" }, ctxSh);
        }
      }

      const before = await auditCount();
      const updated = await learningGoalService.changeStatus(goal.id, { status: to }, ctxSh);
      const after = await auditCount();

      expect(updated.status).toBe(to);
      expect(after - before).toBe(1);

      const audit = await latestAudit();
      expect(audit.action).toBe("LEARNING_GOAL_STATUS_CHANGED");
      expect(JSON.parse(audit.beforeJson!)).toEqual({ status: from });
      expect(JSON.parse(audit.afterJson!)).toEqual({ status: to });
    }
  });

  it("已完成目标回退到进行中 400 且不写审计", async () => {
    const goal = await learningGoalService.create(goalInput("DONE 回退"), ctxSh);
    await learningGoalService.changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh);
    await learningGoalService.changeStatus(goal.id, { status: "DONE" }, ctxSh);

    const before = await auditCount();
    const error = await learningGoalService
      .changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh)
      .catch((caught: unknown) => caught);
    expect((error as AppError).code).toBe("VALIDATION_FAILED");
    expect((error as AppError).status).toBe(400);
    expect(await auditCount()).toBe(before);

    const row = await db.prisma.learningGoal.findUniqueOrThrow({ where: { id: goal.id } });
    expect(row.status).toBe("DONE");
  });

  it("同状态迁移 400 且不写审计；归档端点对已归档目标幂等", async () => {
    const goal = await learningGoalService.create(goalInput("同状态"), ctxSh);
    await learningGoalService.changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh);

    const before = await auditCount();
    await expect(
      learningGoalService.changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
    expect(await auditCount()).toBe(before);

    // 归档端点对已归档目标幂等：200、状态不变、不写审计
    const archived = await learningGoalService.archive(goal.id, ctxSh);
    expect(archived.status).toBe("ARCHIVED");
    const mid = await auditCount();
    const again = await learningGoalService.archive(goal.id, ctxSh);
    expect(again.status).toBe("ARCHIVED");
    expect(await auditCount()).toBe(mid);
  });

  it("已归档是终态：再迁移一律 400 且不写审计", async () => {
    const goal = await learningGoalService.create(goalInput("终态"), ctxSh);
    await learningGoalService.archive(goal.id, ctxSh);

    for (const target of ["NOT_STARTED", "IN_PROGRESS", "PAUSED", "DONE"] as const) {
      const before = await auditCount();
      await expect(
        learningGoalService.changeStatus(goal.id, { status: target }, ctxSh),
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
      expect(await auditCount()).toBe(before);
    }
  });
});

describe("§7-3 / §7-4 累计统计、删除与归档", () => {
  it("累计时长与条数随记录增改删同步，getById 与 list 数字一致", async () => {
    const goal = await learningGoalService.create(goalInput("累计"), ctxSh);

    await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-01",
        durationMinutes: 30,
        content: "背单词",
      }),
      ctxSh,
    );
    let detail = await learningGoalService.getById(goal.id, ctxSh);
    expect(detail.totalMinutes).toBe(30);
    expect(detail.studyCount).toBe(1);

    const second = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-02",
        durationMinutes: 45,
        content: "精听",
      }),
      ctxSh,
    );
    detail = await learningGoalService.getById(goal.id, ctxSh);
    expect(detail.totalMinutes).toBe(75);
    expect(detail.studyCount).toBe(2);

    // 改时长 45 → 60，累计应变成 90
    await studySessionService.update(second.id, { durationMinutes: 60 }, ctxSh);
    const listed = await learningGoalService.list({ q: "累计", page: 1, pageSize: 10 }, ctxSh);
    const item = listed.items.find((row) => row.id === goal.id)!;
    expect(item.totalMinutes).toBe(90);
    expect(item.studyCount).toBe(2);
    expect(item.totalMinutes).toBe(
      (await learningGoalService.getById(goal.id, ctxSh)).totalMinutes,
    );

    // 删一条 → 30/1
    await studySessionService.remove(second.id, ctxSh);
    detail = await learningGoalService.getById(goal.id, ctxSh);
    expect(detail.totalMinutes).toBe(30);
    expect(detail.studyCount).toBe(1);
  });

  it("归档不硬删：目标与记录都还在，重复归档幂等且不重复写审计", async () => {
    const goal = await learningGoalService.create(goalInput("归档不硬删"), ctxSh);
    await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-03",
        durationMinutes: 20,
        content: "归档前的记录",
      }),
      ctxSh,
    );

    const archived = await learningGoalService.archive(goal.id, ctxSh);
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.studyCount).toBe(1);
    expect(archived.totalMinutes).toBe(20);

    const goalRow = await db.prisma.learningGoal.findUnique({ where: { id: goal.id } });
    expect(goalRow).not.toBeNull();
    expect(await db.prisma.studySession.count({ where: { goalId: goal.id } })).toBe(1);

    const before = await auditCount();
    await learningGoalService.archive(goal.id, ctxSh);
    expect(await auditCount()).toBe(before);
  });
});

describe("§7-5 goalId 外键映射", () => {
  it("记录指向不存在的目标 → 400 字段错误（创建与 PATCH 都验），数据未被改动", async () => {
    const missing = `missing_${randomUUID()}`;
    const sessionsBefore = await db.prisma.studySession.count();

    const createError = await studySessionService
      .create(
        createStudySessionSchema.parse({
          goalId: missing,
          occurredLocalDate: "2026-12-04",
          durationMinutes: 10,
          content: "不该落库",
        }),
        ctxSh,
      )
      .catch((caught: unknown) => caught);

    expect((createError as AppError).code).toBe("VALIDATION_FAILED");
    expect((createError as AppError).status).toBe(400);
    expect(fieldErrorsOf(createError).goalId).toBeDefined();
    expect(await db.prisma.studySession.count()).toBe(sessionsBefore);

    const goal = await learningGoalService.create(goalInput("外键 PATCH"), ctxSh);
    const session = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-04",
        durationMinutes: 10,
        content: "原记录",
      }),
      ctxSh,
    );

    const patchError = await studySessionService
      .update(session.id, { goalId: missing }, ctxSh)
      .catch((caught: unknown) => caught);
    expect((patchError as AppError).status).toBe(400);
    expect(fieldErrorsOf(patchError).goalId).toBeDefined();

    const row = await db.prisma.studySession.findUniqueOrThrow({ where: { id: session.id } });
    expect(row.goalId).toBe(goal.id);
  });
});

describe("补充-7 状态不能绕过 /status", () => {
  it("PATCH 目标不接受 status：schema 直接拒绝，状态只能走 /status", () => {
    const result = updateLearningGoalSchema.safeParse({ status: "DONE" });
    expect(result.success).toBe(false);
    // 只有 status 一个键：既被判未知键，也过不了「没有需要更新的字段」
    const result2 = updateLearningGoalSchema.safeParse({ title: "改标题", status: "DONE" });
    expect(result2.success).toBe(false);
    if (!result2.success) {
      expect(result2.error.issues.some((issue) => issue.code === "unrecognized_keys")).toBe(true);
    }
  });
});

describe("补充-8 审计隔离", () => {
  it("学习流水不写审计：建/改/删记录与改目标字段都不计数，只有状态迁移 +1", async () => {
    const before = await auditCount();
    const goal = await learningGoalService.create(goalInput("审计隔离"), ctxSh);
    const session = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-05",
        durationMinutes: 30,
        content: "隔离",
      }),
      ctxSh,
    );
    await learningGoalService.update(
      goal.id,
      { title: "审计隔离-改名", description: "描述" },
      ctxSh,
    );
    await studySessionService.update(session.id, { durationMinutes: 40 }, ctxSh);
    await studySessionService.remove(session.id, ctxSh);
    expect(await auditCount()).toBe(before);

    await learningGoalService.changeStatus(goal.id, { status: "IN_PROGRESS" }, ctxSh);
    expect(await auditCount()).toBe(before + 1);
  });
});

describe("补充-9 审计动作常量契约", () => {
  it("审计动作常量精确 24 条且含学习状态迁移动作", () => {
    // T31 新增 DAILY_REVIEW_SAVED / WEEKLY_REVIEW_SAVED（16 → 18）；
    // T42–T44 新增 3 个 AI 动作（18 → 21）；PDS 新增 3 个日记动作（21 → 24）。
    expect(AUDIT_ACTIONS).toHaveLength(24);
    expect(AUDIT_ACTIONS).toContain("LEARNING_GOAL_STATUS_CHANGED");
    expect(AUDIT_ACTIONS).toContain("DAILY_REVIEW_SAVED");
    expect(AUDIT_ACTIONS).toContain("WEEKLY_REVIEW_SAVED");
    expect(AUDIT_ACTIONS).toContain("AI_SUGGESTION_GENERATED");
    expect(AUDIT_ACTIONS).toContain("AI_DRAFT_GENERATED");
    expect(AUDIT_ACTIONS).toContain("AI_RISKS_GENERATED");
    expect(AUDIT_ACTIONS).toContain("DIARY_SYNC_COMPLETED");
    expect(AUDIT_ACTIONS).toContain("DIARY_MIRROR_CLEARED");
    expect(AUDIT_ACTIONS).toContain("DIARY_ANALYSIS_GENERATED");
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });
});

describe("补充-10 时区", () => {
  it("同一本地日期两个时区各落当日末刻，DTO 回算不偏移一天", async () => {
    const goal = await learningGoalService.create(goalInput("时区"), ctxSh);

    const sh = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-01",
        durationMinutes: 10,
        content: "上海",
      }),
      ctxSh,
    );
    expect(sh.occurredAt).toBe("2026-12-01T15:59:59.999Z");
    expect(sh.occurredLocalDate).toBe("2026-12-01");

    const ny = await studySessionService.create(
      createStudySessionSchema.parse({
        goalId: goal.id,
        occurredLocalDate: "2026-12-01",
        durationMinutes: 10,
        content: "纽约",
      }),
      ctxNy,
    );
    expect(ny.occurredAt).toBe("2026-12-02T04:59:59.999Z");
    expect(ny.occurredLocalDate).toBe("2026-12-01");

    // 目标日期同样按 owner 时区
    const nyGoal = await learningGoalService.create(
      createLearningGoalSchema.parse({
        title: "纽约目标",
        subject: "英语",
        startLocalDate: "2026-12-01",
      }),
      ctxNy,
    );
    expect(nyGoal.startAt).toBe("2026-12-02T04:59:59.999Z");
    expect(nyGoal.startLocalDate).toBe("2026-12-01");
  });
});

describe("补充-11 分页", () => {
  it("pageSize 上限 100，meta 的 total / totalPages 与库内条数一致", async () => {
    expect(listLearningGoalsQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(listLearningGoalsQuerySchema.safeParse({ pageSize: 100 }).success).toBe(true);

    const total = await db.prisma.learningGoal.count();
    const page = await learningGoalService.list({ page: 1, pageSize: 5 }, ctxSh);
    expect(page.meta).toEqual({
      page: 1,
      pageSize: 5,
      total,
      totalPages: Math.ceil(total / 5),
    });
    expect(page.items.length).toBe(Math.min(5, total));
  });
});

describe("补充-12 累计统计无 N+1", () => {
  it("一次 list 只发 3 条查询，不随目标数增长（20 个目标 × 2 条记录实测）", async () => {
    const goalIds: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      const goal = await learningGoalService.create(goalInput(`N+1 目标 ${index}`), ctxSh);
      goalIds.push(goal.id);
      for (const day of ["2026-11-01", "2026-11-02"]) {
        await studySessionService.create(
          createStudySessionSchema.parse({
            goalId: goal.id,
            occurredLocalDate: day,
            durationMinutes: 15,
            content: `N+1 ${index}`,
          }),
          ctxSh,
        );
      }
    }

    const { proxy, calls } = countingClient(db.prisma);
    const countingCtx: ServiceContext = { ...ctxSh, prisma: proxy };

    calls.length = 0;
    const bigPage = await learningGoalService.list({ page: 1, pageSize: 20 }, countingCtx);
    const bigCalls = [...calls];

    calls.length = 0;
    await learningGoalService.list({ page: 1, pageSize: 1 }, countingCtx);
    const smallCalls = [...calls];

    expect(bigPage.items).toHaveLength(20);
    // 只有 findMany + count + 一次 groupBy，绝不逐目标查 study_session
    expect(bigCalls).toEqual([
      "learningGoal.findMany",
      "learningGoal.count",
      "studySession.groupBy",
    ]);
    expect(smallCalls).toEqual(bigCalls);
    expect(bigCalls.some((call) => call === "studySession.findMany")).toBe(false);
    expect(bigCalls.some((call) => call === "studySession.aggregate")).toBe(false);

    // 详情固定两条：findById + aggregate
    calls.length = 0;
    await learningGoalService.getById(goalIds[0]!, countingCtx);
    expect(calls).toEqual(["learningGoal.findUnique", "studySession.aggregate"]);
  });
});
