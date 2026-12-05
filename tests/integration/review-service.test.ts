import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS } from "@/server/audit/audit-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";
import { saveDailyReviewSchema } from "@/modules/review/schemas";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 2 T31：日复盘服务与 API（phase2-design.md §3.4 / §7 T31）。
 *
 * 覆盖：
 * - 日复盘 upsert 幂等（同日两次仍 1 行）、文本三态、`aiDraft` 恒 `null`；
 * - `facts` 与库一致（完成任务 / 新建 / 逾期 / 日志 / 训练 / 学习 / 快速记录）；
 * - 时区边界：当地 00:00 与 23:59:59.999 各落正确日期，前后一毫秒被排除；
 * - 逾期口径：当日未结束时只算到 `now`（当天晚些时候到期的任务不算逾期）；
 * - 审计 `DAILY_REVIEW_SAVED` 写进同一事务且不记整段文本；
 * - 3 个端点未登录 401。
 *
 * 全部用临时 SQLite 库（`tests/helpers/test-db.ts`），不碰真实库。
 */

/** 固定时钟：2026-12-03 10:00（Asia/Shanghai）→ 当地日期 2026-12-03。 */
const FIXED_NOW = new Date("2026-12-03T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

/**
 * 当日 UTC 半开区间（Asia/Shanghai 的 2026-12-03）：
 * `[2026-12-02T16:00:00Z, 2026-12-03T16:00:00Z)`。
 */
const DAY_START = new Date("2026-12-02T16:00:00.000Z");
const DAY_END = new Date("2026-12-03T16:00:00.000Z");
/** 早一毫秒 / 晚一毫秒（边界外）。 */
const BEFORE_DAY = new Date("2026-12-02T15:59:59.999Z");
const AFTER_DAY = new Date("2026-12-03T16:00:00.000Z");

/** 落在区间外的一天，避免各用例互相污染计数。 */
const OUTSIDE_CREATED_AT = new Date("2026-11-01T00:00:00.000Z");

let db: TestDatabase;
let ctx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: TIME_ZONE,
    now: FIXED_NOW,
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

/** 建任务：默认把 `createdAt` 挪到区间外，避免污染 `createdTasks`。 */
async function newTask(data: {
  title?: string;
  status?: string;
  dueAt?: Date | null;
  completedAt?: Date | null;
  createdAt?: Date;
}): Promise<string> {
  const task = await db.prisma.task.create({
    data: {
      title: data.title ?? `任务-${randomUUID()}`,
      status: data.status ?? "TODO",
      dueAt: data.dueAt ?? null,
      completedAt: data.completedAt ?? null,
      createdAt: data.createdAt ?? OUTSIDE_CREATED_AT,
    },
  });
  return task.id;
}

async function newWorkLog(occurredAt: Date, content = "日志"): Promise<string> {
  const log = await db.prisma.workLog.create({ data: { occurredAt, content } });
  return log.id;
}

async function newWorkout(occurredAt: Date, durationMinutes: number | null): Promise<string> {
  const session = await db.prisma.workoutSession.create({
    data: { occurredAt, durationMinutes },
  });
  return session.id;
}

async function newStudy(occurredAt: Date, durationMinutes: number): Promise<string> {
  const session = await db.prisma.studySession.create({
    data: { occurredAt, durationMinutes, content: "学习" },
  });
  return session.id;
}

async function newCapture(occurredAt: Date): Promise<string> {
  const capture = await db.prisma.quickCapture.create({
    data: {
      clientCaptureId: randomUUID(),
      rawText: "随手记",
      occurredAt,
    },
  });
  return capture.id;
}

// ---------------------------------------------------------------------------
// 日复盘
// ---------------------------------------------------------------------------

describe("日复盘 upsert", () => {
  const localDate = "2026-12-03";

  it("同日保存两次仍只有 1 行，文本被覆盖，aiDraft 恒 null", async () => {
    const first = await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({
        localDate,
        highlights: "第一版亮点",
        unfinished: "第一版未完成",
      }),
      ctx,
    );

    const second = await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({
        localDate,
        highlights: "第二版亮点",
        reasons: "第二版原因",
      }),
      ctx,
    );

    expect(second.id).toBe(first.id);
    expect(second.localDate).toBe(localDate);
    expect(second.timezone).toBe(TIME_ZONE);
    // 覆盖的字段变了
    expect(second.highlights).toBe("第二版亮点");
    expect(second.reasons).toBe("第二版原因");
    // 未传的字段保留（局部更新，不是整段覆盖）
    expect(second.unfinished).toBe("第一版未完成");
    // 本期不生成 AI 草稿；finalText 也不由 upsert 写
    expect(second.aiDraft).toBeNull();
    expect(second.finalText).toBeNull();

    expect(await db.prisma.dailyReview.count({ where: { localDate } })).toBe(1);
  });

  it("空串 = 主动清空（落 null），undefined = 不改", async () => {
    await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({
        localDate,
        highlights: "要清空的亮点",
        personalNote: "保留的随记",
      }),
      ctx,
    );

    const cleared = await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({ localDate, highlights: "   " }),
      ctx,
    );
    expect(cleared.highlights).toBeNull();
    // undefined 的字段一个都没动
    expect(cleared.personalNote).toBe("保留的随记");
    expect(cleared.reasons).toBe("第二版原因");
  });

  it("get 命中同一条；未写过的日期返回 null", async () => {
    const found = await dailyReviewService.get(localDate, ctx);
    expect(found?.localDate).toBe(localDate);
    expect(found?.highlights).toBeNull();

    expect(await dailyReviewService.get("2026-01-09", ctx)).toBeNull();
  });

  it("todayLocalDate 按 owner 时区算（不是 UTC 切日）", () => {
    // FIXED_NOW 是 UTC 的 12-03T02:00 → 上海 12-03 10:00
    expect(dailyReviewService.todayLocalDate(ctx)).toBe("2026-12-03");

    const utcCtx = createServiceContext({
      prisma: db.prisma,
      timeZone: "UTC",
      now: new Date("2026-12-02T16:30:00.000Z"),
    });
    // 同一时刻：UTC 还是 12-02，上海已是 12-03
    expect(dailyReviewService.todayLocalDate(utcCtx)).toBe("2026-12-02");

    const shanghaiAtSameInstant = createServiceContext({
      prisma: db.prisma,
      timeZone: TIME_ZONE,
      now: new Date("2026-12-02T16:30:00.000Z"),
    });
    expect(dailyReviewService.todayLocalDate(shanghaiAtSameInstant)).toBe("2026-12-03");
  });
});

describe("日复盘 facts — 与库一致（只数数）", () => {
  const localDate = "2026-12-03";

  beforeAll(async () => {
    // 完成任务：当日一条；前一天最后一毫秒一条（不计入当日）
    await newTask({
      title: "当日完成",
      status: "DONE",
      completedAt: new Date("2026-12-03T01:00:00.000Z"),
    });
    await newTask({
      title: "前一日完成",
      status: "DONE",
      completedAt: BEFORE_DAY,
    });
    // 新建：当日一条（其余都在 OUTSIDE_CREATED_AT）
    await newTask({ title: "当日新建", createdAt: new Date("2026-12-03T02:30:00.000Z") });
    // 逾期：截止已过且仍未完成 → 计入
    await newTask({ title: "已逾期", dueAt: new Date("2026-12-03T00:00:00.000Z") });
    // 当天晚些时候才到期 → 现在（10:00）不算逾期
    await newTask({ title: "今晚到期", dueAt: new Date("2026-12-03T12:00:00.000Z") });
    // 已完成但截止已过 → 不算逾期
    await newTask({
      title: "已完成不算逾期",
      status: "DONE",
      dueAt: new Date("2026-11-30T00:00:00.000Z"),
      completedAt: new Date("2026-11-30T01:00:00.000Z"),
    });

    // 工作日志：当地 00:00 与当地 23:59:59.999 各一条；前后各一毫秒排除
    await newWorkLog(DAY_START, "当地零点");
    await newWorkLog(new Date(DAY_END.getTime() - 1), "当地最后一毫秒");
    await newWorkLog(BEFORE_DAY, "早一毫秒");
    await newWorkLog(AFTER_DAY, "晚一毫秒");

    // 训练：2 次有时长 + 1 次时长未知（计次数、不计分钟）
    await newWorkout(new Date("2026-12-03T01:00:00.000Z"), 45);
    await newWorkout(new Date("2026-12-03T09:00:00.000Z"), 30);
    await newWorkout(new Date("2026-12-03T10:00:00.000Z"), null);

    // 学习：25 + 35 = 60 分钟
    await newStudy(new Date("2026-12-03T00:30:00.000Z"), 25);
    await newStudy(new Date("2026-12-03T03:00:00.000Z"), 35);

    // 快速记录：1 条在区间内
    await newCapture(new Date("2026-12-03T05:00:00.000Z"));
  });

  it("七个数字全部与库一致", async () => {
    const facts = await dailyReviewService.facts(localDate, ctx);

    expect(facts.localDate).toBe(localDate);
    expect(facts.timeZone).toBe(TIME_ZONE);
    expect(facts.completedTasks).toBe(1);
    expect(facts.createdTasks).toBe(1);
    // 只有"已逾期"这一条：今晚到期的还没到期，已完成的不算逾期
    expect(facts.overdueTasks).toBe(1);
    expect(facts.workLogs).toBe(2);
    expect(facts.workoutCount).toBe(3);
    expect(facts.workoutMinutes).toBe(75);
    expect(facts.studyMinutes).toBe(60);
    expect(facts.captures).toBe(1);
  });

  it("当地 00:00 与 23:59:59.999 落在当日，前后一毫秒落到隔壁那天", async () => {
    const previous = await dailyReviewService.facts("2026-12-02", ctx);
    // 前一天：只有"早一毫秒"那条日志，以及"前一日完成"的任务
    expect(previous.workLogs).toBe(1);
    expect(previous.completedTasks).toBe(1);

    const next = await dailyReviewService.facts("2026-12-04", ctx);
    // 后一天：只有"晚一毫秒"那条日志
    expect(next.workLogs).toBe(1);
    expect(next.completedTasks).toBe(0);
  });

  it("未来的日期不报逾期（截止线还没走到那一天）", async () => {
    const future = await dailyReviewService.facts("2027-06-01", ctx);
    expect(future.overdueTasks).toBe(0);
    expect(future.workLogs).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 审计
// ---------------------------------------------------------------------------

describe("复盘审计", () => {
  it("日复盘每次保存写一条 DAILY_REVIEW_SAVED，beforeJson 只记日期", async () => {
    const localDate = "2026-12-20";
    const first = await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({ localDate, highlights: "第一次" }),
      ctx,
    );
    const second = await dailyReviewService.upsert(
      saveDailyReviewSchema.parse({ localDate, highlights: "第二次，正文很长也不该进审计表" }),
      ctx,
    );

    const events = await db.prisma.auditEvent.findMany({
      where: { action: "DAILY_REVIEW_SAVED", entityId: first.id },
      orderBy: { createdAt: "asc" },
    });
    expect(events).toHaveLength(2);
    expect(events[0]?.beforeJson).toBeNull();
    expect(events[0]?.afterJson).toBe(JSON.stringify({ localDate }));
    expect(events[1]?.beforeJson).toBe(JSON.stringify({ localDate }));
    expect(events[1]?.afterJson).toBe(JSON.stringify({ localDate }));
    // 正文不进审计
    for (const event of events) {
      expect(event.afterJson ?? "").not.toContain("正文很长");
      expect(event.beforeJson ?? "").not.toContain("正文很长");
    }
    expect(second.id).toBe(first.id);
  });

  it("审计动作常量精确 17 条，且含日复盘动作", () => {
    expect(AUDIT_ACTIONS).toHaveLength(17);
    expect(AUDIT_ACTIONS).toContain("DAILY_REVIEW_SAVED");
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });
});

// ---------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------

describe("review routes — 未登录拒绝", () => {
  it("2 条路由（3 个端点）未登录都返回 401 + UNAUTHENTICATED", async () => {
    const daily = await import("@/app/api/reviews/daily/route");
    const dailyFacts = await import("@/app/api/reviews/daily/facts/route");

    const base = "http://localhost:3000";
    const get = (path: string) => new NextRequest(`${base}${path}`, { method: "GET" });
    const put = (path: string, body: unknown) =>
      new NextRequest(`${base}${path}`, {
        method: "PUT",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify(body),
      });

    const emptyCtx = {};

    const responses = await Promise.all([
      daily.GET(get("/api/reviews/daily?localDate=2026-12-03"), emptyCtx),
      daily.PUT(put("/api/reviews/daily", { localDate: "2026-12-03", highlights: "x" }), emptyCtx),
      dailyFacts.GET(get("/api/reviews/daily/facts?localDate=2026-12-03"), emptyCtx),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe("UNAUTHENTICATED");
    }
  });
});
