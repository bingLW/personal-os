import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { dailyReviewService } from "@/server/services/daily-review-service";
import { weeklyReviewService } from "@/server/services/weekly-review-service";
import { saveDailyReviewSchema, saveWeeklyReviewSchema } from "@/modules/review/schemas";
import { weekStartLocalDate } from "@/modules/review/rules/week";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T31 独立验证（QA 侧，保留为长期回归）。
 *
 * 与工程师的 `review-service.test.ts` 独立重写：断言一律以**直接查库**或
 * **独立写的 SQL** 为准，不引用被测服务的返回值自证。
 *
 * 这些点静默回归的代价很高（伪造 factsJson 入库、三态误清空、审计抄正文、
 * 周键错一天），因此验证件验完不删。
 */

const TZ = "Asia/Shanghai";
/** 当地 2026-12-03 10:00（周四）。 */
const NOW = new Date("2026-12-03T02:00:00.000Z");
/** 当地 2026-12-03 的 UTC 半开区间。 */
const DAY_START = new Date("2026-12-02T16:00:00.000Z");
const DAY_END = new Date("2026-12-03T16:00:00.000Z");
/** 远离各测试区间，避免污染 createdAt 计数。 */
const OUTSIDE = new Date("2026-01-01T00:00:00.000Z");

let db: TestDatabase;
let ctx: ServiceContext;

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({ prisma: db.prisma, timeZone: TZ, now: NOW });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

beforeEach(async () => {
  await db.prisma.exerciseSet.deleteMany();
  await db.prisma.workoutSession.deleteMany();
  await db.prisma.studySession.deleteMany();
  await db.prisma.workLog.deleteMany();
  await db.prisma.task.deleteMany();
  await db.prisma.quickCapture.deleteMany();
  await db.prisma.dailyReview.deleteMany();
  await db.prisma.weeklyReview.deleteMany();
  await db.prisma.auditEvent.deleteMany();
});

async function mkTask(data: {
  status?: string;
  dueAt?: Date | null;
  completedAt?: Date | null;
  createdAt?: Date;
  archivedAt?: Date | null;
}): Promise<string> {
  const row = await db.prisma.task.create({
    data: {
      title: `qa-${randomUUID()}`,
      status: data.status ?? "TODO",
      dueAt: data.dueAt ?? null,
      completedAt: data.completedAt ?? null,
      createdAt: data.createdAt ?? OUTSIDE,
      archivedAt: data.archivedAt ?? null,
    },
  });
  return row.id;
}

function countOf(value: unknown): number {
  return Number(value);
}

async function rawCount(sql: string, ...params: unknown[]): Promise<number> {
  const rows = await db.prisma.$queryRawUnsafe<Array<{ c: unknown }>>(sql, ...params);
  return countOf(rows[0]?.c ?? 0);
}

describe("证伪 1：伪造 factsJson 不入库", () => {
  it("客户端传 9999 / 123456，库里必须是服务端重算值", async () => {
    await mkTask({ status: "DONE", completedAt: new Date("2026-12-01T00:00:00.000Z") });
    await db.prisma.workoutSession.create({
      data: { occurredAt: new Date("2026-12-01T00:00:00.000Z"), durationMinutes: 30 },
    });
    await db.prisma.studySession.create({
      data: {
        occurredAt: new Date("2026-12-01T01:00:00.000Z"),
        durationMinutes: 45,
        content: "qa",
      },
    });

    const expected = await weeklyReviewService.facts("2026-11-30", ctx, { weekStartsOn: 1 });
    expect(expected.completedTasks).toBe(1);
    expect(expected.studyMinutes).toBe(45);

    const dto = await weeklyReviewService.upsert(
      {
        weekStartLocalDate: "2026-11-30",
        finalText: "qa",
        factsJson: { completedTasks: 9999, studyMinutes: 123456 },
      },
      ctx,
      { weekStartsOn: 1 },
    );
    expect(dto.facts).toEqual(expected);

    const rows = await db.prisma.$queryRawUnsafe<Array<{ factsJson: string }>>(
      `SELECT factsJson FROM weekly_review WHERE weekStartLocalDate = ?`,
      "2026-11-30",
    );
    const stored = rows[0]?.factsJson ?? "";
    expect(stored).not.toContain("9999");
    expect(stored).not.toContain("123456");
    expect(JSON.parse(stored)).toEqual(expected);
  });
});

describe("证伪 2：文本三态（直接查库）", () => {
  it("只改一个框不清空另外三个；空串/全空白落 null；前后空格原样保留", async () => {
    const date = "2026-12-03";
    await dailyReviewService.upsert(
      {
        localDate: date,
        highlights: "亮点原值",
        unfinished: "未完成原值",
        reasons: "原因原值",
        personalNote: "随记原值",
      },
      ctx,
    );

    await dailyReviewService.upsert({ localDate: date, highlights: "只改亮点" }, ctx);

    let rows = await db.prisma.$queryRawUnsafe<
      Array<{
        highlights: string | null;
        unfinished: string | null;
        reasons: string | null;
        personalNote: string | null;
        aiDraft: string | null;
      }>
    >(`SELECT highlights, unfinished, reasons, personalNote, aiDraft FROM daily_review WHERE localDate = ?`, date);

    expect(rows[0]?.highlights).toBe("只改亮点");
    expect(rows[0]?.unfinished).toBe("未完成原值");
    expect(rows[0]?.reasons).toBe("原因原值");
    expect(rows[0]?.personalNote).toBe("随记原值");
    expect(rows[0]?.aiDraft).toBeNull();

    await dailyReviewService.upsert(
      { localDate: date, unfinished: "", reasons: "   ", personalNote: "  abc  " },
      ctx,
    );

    rows = await db.prisma.$queryRawUnsafe(
      `SELECT highlights, unfinished, reasons, personalNote FROM daily_review WHERE localDate = ?`,
      date,
    );
    expect(rows[0]?.highlights).toBe("只改亮点");
    expect(rows[0]?.unfinished).toBeNull();
    expect(rows[0]?.reasons).toBeNull();
    expect(rows[0]?.personalNote).toBe("  abc  ");
  });

  it("输入 schema 拒绝 aiDraft 字段（.strict）", () => {
    const result = saveDailyReviewSchema.safeParse({
      localDate: "2026-12-03",
      aiDraft: "AI 写的",
    });
    expect(result.success).toBe(false);
  });
});

describe("证伪 3：周键按 owner weekStartsOn", () => {
  it("默认周首日 2026-11-30；weekStartsOn=0 时 2026-11-29", () => {
    expect(weeklyReviewService.currentWeekStart(ctx, { weekStartsOn: 1 })).toBe("2026-11-30");
    expect(weeklyReviewService.currentWeekStart(ctx, { weekStartsOn: 0 })).toBe("2026-11-29");
  });

  it("跨年：2026-12-31 / 2027-01-01 归到 2026-12-28（周一）或 2026-12-27（周日）", () => {
    expect(weekStartLocalDate("2026-12-31", 1)).toBe("2026-12-28");
    expect(weekStartLocalDate("2027-01-01", 1)).toBe("2026-12-28");
    expect(weekStartLocalDate("2026-12-31", 0)).toBe("2026-12-27");
    expect(weekStartLocalDate("2027-01-01", 0)).toBe("2026-12-27");
  });
});

describe("证伪 4：非周首日写入 400 且不入库", () => {
  it("PUT 2026-12-02（周三）→ 400，库里 0 行", async () => {
    const parsed = saveWeeklyReviewSchema.parse({
      weekStartLocalDate: "2026-12-02",
      finalText: "qa",
    });

    let caught: unknown = null;
    try {
      await weeklyReviewService.upsert(parsed, ctx, { weekStartsOn: 1 });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).status).toBe(400);
    expect((caught as AppError).code).toBe("VALIDATION_FAILED");

    const rows = await db.prisma.$queryRawUnsafe<Array<{ c: unknown }>>(
      `SELECT COUNT(*) AS c FROM weekly_review WHERE weekStartLocalDate = ?`,
      "2026-12-02",
    );
    expect(countOf(rows[0]?.c)).toBe(0);
  });
});

describe("证伪 5：get 不校验周首日，已有行可读", () => {
  it("库里手工塞 2026-12-02 的行，GET 能读到；坏 factsJson 退化为 null", async () => {
    await db.prisma.weeklyReview.create({
      data: {
        weekStartLocalDate: "2026-12-02",
        timezone: TZ,
        factsJson: "not-json",
        finalText: "历史行",
      },
    });

    const dto = await weeklyReviewService.get("2026-12-02", ctx);
    expect(dto).not.toBeNull();
    expect(dto?.weekStartLocalDate).toBe("2026-12-02");
    expect(dto?.finalText).toBe("历史行");
    expect(dto?.facts).toBeNull();
  });
});

describe("证伪 6：日 facts 七项与独立 SQL 一致", () => {
  it("完成/新建/逾期/日志/训练/学习/快速记录全部对上", async () => {
    await mkTask({ status: "DONE", completedAt: DAY_START }); // 含起点
    await mkTask({ status: "DONE", completedAt: new Date(DAY_END.getTime() - 1) }); // 终点前一毫秒
    await mkTask({ status: "DONE", completedAt: DAY_END }); // 半开区间外
    await mkTask({ status: "DONE", completedAt: new Date(DAY_START.getTime() - 1) }); // 起点前一毫秒

    await mkTask({ createdAt: new Date("2026-12-03T00:00:00.000Z") });
    await mkTask({ createdAt: DAY_END });

    await mkTask({ dueAt: new Date("2026-12-02T15:00:00.000Z") }); // 昨天 23:00 → 逾期
    await mkTask({ dueAt: new Date("2026-12-03T15:00:00.000Z") }); // 今天 23:00 → 未逾期
    await mkTask({ dueAt: new Date("2026-12-04T15:00:00.000Z") }); // 明天 → 未逾期
    await mkTask({ status: "DONE", dueAt: new Date("2026-12-01T15:00:00.000Z") });
    await mkTask({
      dueAt: new Date("2026-12-01T15:00:00.000Z"),
      archivedAt: new Date("2026-12-02T00:00:00.000Z"),
    });
    await mkTask({ status: "CANCELLED", dueAt: new Date("2026-12-01T15:00:00.000Z") });

    await db.prisma.workLog.create({
      data: { occurredAt: new Date("2026-12-03T01:00:00.000Z"), content: "in-1" },
    });
    await db.prisma.workLog.create({
      data: { occurredAt: new Date("2026-12-03T02:00:00.000Z"), content: "in-2" },
    });
    await db.prisma.workLog.create({
      data: { occurredAt: new Date("2026-12-04T02:00:00.000Z"), content: "out" },
    });

    await db.prisma.workoutSession.create({
      data: { occurredAt: new Date("2026-12-03T03:00:00.000Z"), durationMinutes: 30 },
    });
    await db.prisma.workoutSession.create({
      data: { occurredAt: new Date("2026-12-03T04:00:00.000Z"), durationMinutes: null },
    });
    await db.prisma.workoutSession.create({
      data: { occurredAt: new Date("2026-12-05T04:00:00.000Z"), durationMinutes: 20 },
    });

    await db.prisma.studySession.create({
      data: {
        occurredAt: new Date("2026-12-03T05:00:00.000Z"),
        durationMinutes: 40,
        content: "in",
      },
    });
    await db.prisma.studySession.create({
      data: {
        occurredAt: new Date("2026-12-05T05:00:00.000Z"),
        durationMinutes: 10,
        content: "out",
      },
    });

    for (const occurredAt of [
      "2026-12-03T06:00:00.000Z",
      "2026-12-03T07:00:00.000Z",
      "2026-12-03T08:00:00.000Z",
    ]) {
      await db.prisma.quickCapture.create({
        data: { clientCaptureId: randomUUID(), rawText: "qa", occurredAt: new Date(occurredAt) },
      });
    }
    await db.prisma.quickCapture.create({
      data: {
        clientCaptureId: randomUUID(),
        rawText: "out",
        occurredAt: new Date("2026-12-05T08:00:00.000Z"),
      },
    });

    const facts = await dailyReviewService.facts("2026-12-03", ctx);

    const completed = await rawCount(
      `SELECT COUNT(*) AS c FROM "task" WHERE completedAt >= ? AND completedAt < ?`,
      DAY_START,
      DAY_END,
    );
    const created = await rawCount(
      `SELECT COUNT(*) AS c FROM "task" WHERE createdAt >= ? AND createdAt < ?`,
      DAY_START,
      DAY_END,
    );
    const overdue = await rawCount(
      `SELECT COUNT(*) AS c FROM "task" WHERE archivedAt IS NULL AND status NOT IN ('DONE','CANCELLED') AND dueAt < ?`,
      NOW,
    );
    const logs = await rawCount(
      `SELECT COUNT(*) AS c FROM work_log WHERE occurredAt >= ? AND occurredAt < ?`,
      DAY_START,
      DAY_END,
    );
    const workouts = await db.prisma.$queryRawUnsafe<Array<{ c: unknown; m: unknown }>>(
      `SELECT COUNT(*) AS c, COALESCE(SUM(durationMinutes), 0) AS m FROM workout_session WHERE occurredAt >= ? AND occurredAt < ?`,
      DAY_START,
      DAY_END,
    );
    const study = await db.prisma.$queryRawUnsafe<Array<{ m: unknown }>>(
      `SELECT COALESCE(SUM(durationMinutes), 0) AS m FROM study_session WHERE occurredAt >= ? AND occurredAt < ?`,
      DAY_START,
      DAY_END,
    );
    const captures = await rawCount(
      `SELECT COUNT(*) AS c FROM quick_capture WHERE occurredAt >= ? AND occurredAt < ?`,
      DAY_START,
      DAY_END,
    );

    expect(facts).toMatchObject({
      localDate: "2026-12-03",
      completedTasks: completed,
      createdTasks: created,
      overdueTasks: overdue,
      workLogs: logs,
      workoutCount: countOf(workouts[0]?.c),
      workoutMinutes: countOf(workouts[0]?.m),
      studyMinutes: countOf(study[0]?.m),
      captures,
    });
    expect(facts.completedTasks).toBe(2);
    expect(facts.createdTasks).toBe(1);
    expect(facts.overdueTasks).toBe(1);
  });

  it("过去的日期按当日结束算逾期；未来日期恒 0", async () => {
    await mkTask({ dueAt: new Date("2026-12-02T15:00:00.000Z") }); // 当日 23:00 截止
    await mkTask({ dueAt: new Date("2026-12-03T15:00:00.000Z") }); // 次日才截止

    const past = await dailyReviewService.facts("2026-12-02", ctx);
    expect(past.overdueTasks).toBe(1);

    const future = await dailyReviewService.facts("2026-12-10", ctx);
    expect(future.overdueTasks).toBe(0);
  });

  it("DST 日（America/New_York 2026-03-08）只有 23 小时", async () => {
    const nyCtx = createServiceContext({
      prisma: db.prisma,
      timeZone: "America/New_York",
      now: new Date("2026-03-09T12:00:00.000Z"),
    });

    await mkTask({ status: "DONE", completedAt: new Date("2026-03-08T05:00:00.000Z") });
    await mkTask({ status: "DONE", completedAt: new Date("2026-03-09T03:59:59.999Z") });
    await mkTask({ status: "DONE", completedAt: new Date("2026-03-09T04:00:00.000Z") });
    await mkTask({ status: "DONE", completedAt: new Date("2026-03-08T04:59:59.999Z") });

    const facts = await dailyReviewService.facts("2026-03-08", nyCtx);
    expect(facts.completedTasks).toBe(2);
  });

  it("todayLocalDate 按 owner 时区切日，不是 UTC", () => {
    const late = createServiceContext({
      prisma: db.prisma,
      timeZone: TZ,
      now: new Date("2026-12-03T18:00:00.000Z"),
    });
    expect(dailyReviewService.todayLocalDate(late)).toBe("2026-12-04");
  });
});

describe("证伪 7：审计不记正文", () => {
  it("200 字特征串不进 beforeJson / afterJson", async () => {
    const marker = `QA-${"秘密".repeat(100)}`;
    const dto = await dailyReviewService.upsert(
      { localDate: "2026-12-03", highlights: marker },
      ctx,
    );

    const rows = await db.prisma.$queryRawUnsafe<
      Array<{ beforeJson: string | null; afterJson: string | null; action: string }>
    >(`SELECT action, beforeJson, afterJson FROM audit_event WHERE entityId = ?`, dto.id);

    expect(rows.length).toBe(1);
    expect(rows[0]?.action).toBe("DAILY_REVIEW_SAVED");
    expect(rows[0]?.beforeJson ?? "").not.toContain("秘密");
    expect(rows[0]?.afterJson ?? "").not.toContain("秘密");
    expect(rows[0]?.afterJson).toBe(JSON.stringify({ localDate: "2026-12-03" }));
  });

  it("周复盘审计同样只记周键", async () => {
    const dto = await weeklyReviewService.upsert(
      { weekStartLocalDate: "2026-11-30", finalText: "周正文-特征串-XYZ" },
      ctx,
      { weekStartsOn: 1 },
    );

    const rows = await db.prisma.$queryRawUnsafe<Array<{ afterJson: string | null }>>(
      `SELECT afterJson FROM audit_event WHERE entityId = ? AND action = 'WEEKLY_REVIEW_SAVED'`,
      dto.id,
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.afterJson ?? "").not.toContain("特征串");
    expect(rows[0]?.afterJson).toBe(JSON.stringify({ weekStartLocalDate: "2026-11-30" }));
  });
});

describe("证伪 8：6 个端点未登录全部 401", () => {
  it("GET/PUT daily + facts，GET/PUT weekly + facts", async () => {
    const daily = await import("@/app/api/reviews/daily/route");
    const dailyFacts = await import("@/app/api/reviews/daily/facts/route");
    const weekly = await import("@/app/api/reviews/weekly/route");
    const weeklyFacts = await import("@/app/api/reviews/weekly/facts/route");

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
      daily.GET(get("/api/reviews/daily"), emptyCtx),
      daily.PUT(put("/api/reviews/daily", { localDate: "2026-12-03" }), emptyCtx),
      dailyFacts.GET(get("/api/reviews/daily/facts?localDate=2026-12-03"), emptyCtx),
      weekly.GET(get("/api/reviews/weekly"), emptyCtx),
      weekly.PUT(put("/api/reviews/weekly", { weekStartLocalDate: "2026-11-30" }), emptyCtx),
      weeklyFacts.GET(get("/api/reviews/weekly/facts?weekStartLocalDate=2026-11-30"), emptyCtx),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe("UNAUTHENTICATED");
    }
  });
});
