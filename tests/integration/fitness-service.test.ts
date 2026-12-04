import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  createBodyMetricSchema,
  createExerciseSchema,
  createWorkoutSessionSchema,
  updateWorkoutSessionSchema,
} from "@/modules/fitness/schemas";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { exerciseService } from "@/server/services/exercise-service";
import { workoutService } from "@/server/services/workout-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 2 T25：健身服务与 API（phase2-design.md §3.1 / §7）。
 *
 * 覆盖：会话 + 动作组创建、动作库 upsert、setOrder 校验、整体替换与回滚、
 * 级联删除、复制、指标筛选与趋势时区、动作库同名冲突、列表筛选、未登录 401。
 * 全部使用临时 SQLite 库，绝不连开发库。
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

/** 读取 AppError 的字段错误，供 400 断言使用。 */
function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(AppError);
  const details = (error as AppError).details as
    | { fieldErrors?: Record<string, string[]> }
    | undefined;
  return details?.fieldErrors ?? {};
}

describe("fitness schemas — 枚举、默认值与动作组边界", () => {
  it("workoutType 默认 STRENGTH；perceivedEffort 上限 10；非法枚举被拒", () => {
    const base = { occurredLocalDate: "2026-12-03", sets: [] };

    const parsed = createWorkoutSessionSchema.parse(base);
    expect(parsed.workoutType).toBe("STRENGTH");

    expect(createWorkoutSessionSchema.safeParse({ ...base, workoutType: "YOGA" }).success).toBe(
      false,
    );
    expect(createWorkoutSessionSchema.safeParse({ ...base, perceivedEffort: 11 }).success).toBe(
      false,
    );
    expect(createWorkoutSessionSchema.safeParse({ ...base, perceivedEffort: 10 }).success).toBe(
      true,
    );
    expect(createWorkoutSessionSchema.safeParse({ ...base, durationMinutes: 0 }).success).toBe(
      false,
    );
    expect(createWorkoutSessionSchema.safeParse({ ...base, durationMinutes: 1441 }).success).toBe(
      false,
    );
  });

  it("动作组二选一：都不给 / setOrder 越界 / 客户端传 snapshot 均被 strict 拒绝", () => {
    const header = { occurredLocalDate: "2026-12-03" };

    expect(
      createWorkoutSessionSchema.safeParse({ ...header, sets: [{ setOrder: 1 }] }).success,
    ).toBe(false);
    expect(
      createWorkoutSessionSchema.safeParse({
        ...header,
        sets: [{ setOrder: 0, exerciseName: "深蹲" }],
      }).success,
    ).toBe(false);
    expect(
      createWorkoutSessionSchema.safeParse({
        ...header,
        sets: [{ setOrder: 101, exerciseName: "深蹲" }],
      }).success,
    ).toBe(false);
    // exerciseNameSnapshot 由服务端写，客户端不可传
    expect(
      createWorkoutSessionSchema.safeParse({
        ...header,
        sets: [{ setOrder: 1, exerciseName: "深蹲", exerciseNameSnapshot: "伪造" }],
      }).success,
    ).toBe(false);
    // 正常一条能通过
    expect(
      createWorkoutSessionSchema.safeParse({
        ...header,
        sets: [{ setOrder: 1, exerciseName: "深蹲", weight: 60, reps: 5 }],
      }).success,
    ).toBe(true);
  });
});

describe("workoutService.create — 会话 + 动作组", () => {
  it("建训练（3 组）→ 会话 1 行 + 组 3 行，setOrder 连续、快照已写、容量正确", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        workoutType: "STRENGTH",
        occurredLocalDate: "2026-12-03",
        durationMinutes: 45,
        perceivedEffort: 7,
        sets: [
          { exerciseName: "深蹲", setOrder: 1, weight: 60, reps: 5 },
          { exerciseName: "深蹲", setOrder: 2, weight: 70, reps: 5 },
          { exerciseName: "卧推", setOrder: 3, weight: 40, reps: 8 },
        ],
      }),
      ctx,
    );

    expect(await db.prisma.workoutSession.count({ where: { id: created.id } })).toBe(1);
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(3);
    expect(created.sets.map((set) => set.setOrder)).toEqual([1, 2, 3]);
    expect(created.sets.every((set) => set.exerciseNameSnapshot.length > 0)).toBe(true);
    expect(created.setsCount).toBe(3);
    // 60*5 + 70*5 + 40*8 = 300 + 350 + 320 = 970
    expect(created.totalVolume).toBe(970);
    expect(created.occurredLocalDate).toBe("2026-12-03");
  });

  it("只给 exerciseName 自动建动作库（isCustom=true），同名复用同一 exerciseId", async () => {
    const session = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-04",
        sets: [
          { exerciseName: "硬拉", setOrder: 1, weight: 100, reps: 3 },
          { exerciseName: "硬拉", setOrder: 2, weight: 100, reps: 3 },
        ],
      }),
      ctx,
    );

    const exercises = await db.prisma.exercise.findMany({ where: { name: "硬拉" } });
    expect(exercises).toHaveLength(1);
    expect(exercises[0]!.isCustom).toBe(true);

    const exerciseIds = session.sets.map((set) => set.exerciseId);
    expect(new Set(exerciseIds).size).toBe(1);
    expect(exerciseIds[0]).toBe(exercises[0]!.id);
  });

  it("setOrder 重复 → 400 字段错误，且不留下半截会话", async () => {
    const before = await db.prisma.workoutSession.count();
    const input = createWorkoutSessionSchema.parse({
      occurredLocalDate: "2026-12-05",
      sets: [
        { exerciseName: "引体向上", setOrder: 1 },
        { exerciseName: "引体向上", setOrder: 1 },
      ],
    });

    const error = await workoutService.create(input, ctx).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("VALIDATION_FAILED");
    expect((error as AppError).status).toBe(400);
    expect(fieldErrorsOf(error).sets?.length).toBeGreaterThan(0);

    expect(await db.prisma.workoutSession.count()).toBe(before);
  });
});

describe("workoutService.update — sets 整体替换与回滚", () => {
  it("替换后旧组被真正删除、新组写入，头部字段同时生效", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-06",
        sets: [
          { exerciseName: "划船", setOrder: 1, weight: 50, reps: 10 },
          { exerciseName: "划船", setOrder: 2, weight: 50, reps: 10 },
        ],
      }),
      ctx,
    );
    const oldSetIds = created.sets.map((set) => set.id);

    const updated = await workoutService.update(
      created.id,
      updateWorkoutSessionSchema.parse({
        notes: "改备注",
        sets: [{ exerciseName: "划船", setOrder: 1, weight: 55, reps: 8 }],
      }),
      ctx,
    );

    expect(updated.notes).toBe("改备注");
    expect(updated.sets).toHaveLength(1);
    expect(updated.sets[0]!.weight).toBe(55);

    const remaining = await db.prisma.exerciseSet.findMany({
      where: { id: { in: oldSetIds } },
    });
    expect(remaining).toHaveLength(0);
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(1);
  });

  it("替换组失败整体回滚：旧组仍在、头部改动未生效", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-07",
        sets: [{ exerciseName: "推举", setOrder: 1, weight: 30, reps: 10 }],
      }),
      ctx,
    );
    const oldSetIds = created.sets.map((set) => set.id);

    const error = await workoutService
      .update(
        created.id,
        updateWorkoutSessionSchema.parse({
          notes: "不该生效",
          // 不存在的动作 → 400，验证事务整体回滚
          sets: [{ exerciseId: randomUUID(), setOrder: 1 }],
        }),
        ctx,
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("VALIDATION_FAILED");

    const after = await workoutService.getById(created.id, "Asia/Shanghai", ctx);
    expect(after.notes).toBeNull();
    expect(after.sets.map((set) => set.id)).toEqual(oldSetIds);
  });
});

describe("workoutService.remove — 硬删除与级联", () => {
  it("删除会话后 exercise_set 靠 onDelete: Cascade 级联清空", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-08",
        sets: [
          { exerciseName: "深蹲", setOrder: 1, weight: 80, reps: 5 },
          { exerciseName: "深蹲", setOrder: 2, weight: 80, reps: 5 },
        ],
      }),
      ctx,
    );

    const result = await workoutService.remove(created.id, ctx);
    expect(result.id).toBe(created.id);

    expect(await db.prisma.workoutSession.findUnique({ where: { id: created.id } })).toBeNull();
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(0);
  });

  it("删除不存在的会话 → 404 NOT_FOUND", async () => {
    await expect(workoutService.remove(`missing_${randomUUID()}`, ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });
});

describe("workoutService.duplicate — 复制历史训练", () => {
  it("复制到新日期：新会话 id 不同、组数与快照一致，原会话不动", async () => {
    const source = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-09",
        durationMinutes: 30,
        sets: [
          { exerciseName: "深蹲", setOrder: 1, weight: 60, reps: 5 },
          { exerciseName: "深蹲", setOrder: 2, weight: 60, reps: 5 },
        ],
      }),
      ctx,
    );

    const copy = await workoutService.duplicate(source.id, "2026-12-10", ctx);
    expect(copy.id).not.toBe(source.id);
    expect(copy.occurredLocalDate).toBe("2026-12-10");
    expect(copy.setsCount).toBe(source.setsCount);
    expect(copy.sets.map((set) => set.exerciseNameSnapshot)).toEqual(
      source.sets.map((set) => set.exerciseNameSnapshot),
    );

    const origin = await workoutService.getById(source.id, "Asia/Shanghai", ctx);
    expect(origin.occurredLocalDate).toBe("2026-12-09");
    expect(origin.sets).toHaveLength(2);
    expect(await db.prisma.workoutSession.count({ where: { id: copy.id } })).toBe(1);
  });
});

describe("workoutService.list — 类型与日期区间筛选", () => {
  it("按 workoutType 与日期区间过滤，localDate 按 owner 时区回算", async () => {
    await workoutService.create(
      createWorkoutSessionSchema.parse({ workoutType: "CARDIO", occurredLocalDate: "2026-11-01" }),
      ctx,
    );
    await workoutService.create(
      createWorkoutSessionSchema.parse({
        workoutType: "STRENGTH",
        occurredLocalDate: "2026-11-02",
        sets: [{ exerciseName: "深蹲", setOrder: 1, weight: 50, reps: 5 }],
      }),
      ctx,
    );

    const cardio = await workoutService.list(
      {
        workoutType: "CARDIO",
        fromLocalDate: "2026-11-01",
        toLocalDate: "2026-11-02",
        page: 1,
        pageSize: 10,
      },
      ctx,
    );

    expect(cardio.meta.total).toBe(1);
    expect(cardio.items.every((item) => item.workoutType === "CARDIO")).toBe(true);
    expect(cardio.items[0]!.occurredLocalDate).toBe("2026-11-01");
    // 非力量训练容量恒为 0
    expect(cardio.items[0]!.totalVolume).toBe(0);
  });
});

describe("bodyMetricService — 筛选与趋势", () => {
  it("按指标类型与日期区间筛选，列表按 measuredAt 倒序", async () => {
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WEIGHT",
        value: 70.5,
        unit: "kg",
        measuredLocalDate: "2026-12-01",
      }),
      ctx,
    );
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WEIGHT",
        value: 71.2,
        unit: "kg",
        measuredLocalDate: "2026-12-05",
      }),
      ctx,
    );
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WAIST",
        value: 80,
        unit: "cm",
        measuredLocalDate: "2026-12-03",
      }),
      ctx,
    );

    const weight = await bodyMetricService.list(
      { metricType: "WEIGHT", page: 1, pageSize: 10 },
      ctx,
    );
    expect(weight.meta.total).toBe(2);
    expect(weight.items.every((item) => item.metricType === "WEIGHT")).toBe(true);
    expect(weight.items.map((item) => item.measuredLocalDate)).toEqual([
      "2026-12-05",
      "2026-12-01",
    ]);

    const ranged = await bodyMetricService.list(
      {
        metricType: "WEIGHT",
        fromLocalDate: "2026-12-02",
        toLocalDate: "2026-12-06",
        page: 1,
        pageSize: 10,
      },
      ctx,
    );
    expect(ranged.meta.total).toBe(1);
    expect(ranged.items[0]!.value).toBe(71.2);
    expect(ranged.items[0]!.measuredLocalDate).toBe("2026-12-05");
  });

  it("趋势点按时间升序；localDate 按 owner 时区回算（跨日验证）", async () => {
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "BODY_FAT",
        value: 18,
        unit: "%",
        measuredLocalDate: "2026-12-08",
      }),
      ctx,
    );
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "BODY_FAT",
        value: 17.5,
        unit: "%",
        measuredLocalDate: "2026-12-01",
      }),
      ctx,
    );

    const trend = await bodyMetricService.trend("BODY_FAT", ctx);
    expect(trend.map((point) => point.localDate)).toEqual(["2026-12-01", "2026-12-08"]);
    expect(trend.map((point) => point.value)).toEqual([17.5, 18]);

    // 用纽约时区验证：当地 12-01 23:59 对应 UTC 12-02 04:59，localDate 必须仍是 12-01。
    const ctxNewYork = createServiceContext({
      prisma: db.prisma,
      timeZone: "America/New_York",
      now: ctx.now,
    });
    const measured = await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "CHEST",
        value: 100,
        unit: "cm",
        measuredLocalDate: "2026-12-01",
      }),
      ctxNewYork,
    );
    expect(measured.measuredAt).toBe("2026-12-02T04:59:59.999Z");
    expect(measured.measuredLocalDate).toBe("2026-12-01");
  });

  it("删除指标后消失；删除不存在 → 404", async () => {
    const created = await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WEIGHT",
        value: 65,
        unit: "kg",
        measuredLocalDate: "2026-12-11",
      }),
      ctx,
    );
    await bodyMetricService.remove(created.id, ctx);
    expect(await db.prisma.bodyMetric.findUnique({ where: { id: created.id } })).toBeNull();

    await expect(bodyMetricService.remove(created.id, ctx)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });
});

describe("exerciseService — 动作库唯一性", () => {
  it("同名动作 → 409 CONFLICT", async () => {
    const name = `哑铃弯举-${randomUUID()}`;
    const first = await exerciseService.create(createExerciseSchema.parse({ name }), ctx);
    expect(first.isCustom).toBe(true);

    await expect(
      exerciseService.create(createExerciseSchema.parse({ name }), ctx),
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});

describe("fitness routes — 未登录拒绝", () => {
  it("七个路由（12 个端点）未登录都返回 401 + UNAUTHENTICATED", async () => {
    const sessions = await import("@/app/api/fitness/sessions/route");
    const sessionItem = await import("@/app/api/fitness/sessions/[id]/route");
    const duplicate = await import("@/app/api/fitness/sessions/[id]/duplicate/route");
    const exercises = await import("@/app/api/fitness/exercises/route");
    const metrics = await import("@/app/api/fitness/metrics/route");
    const metricItem = await import("@/app/api/fitness/metrics/[id]/route");
    const trend = await import("@/app/api/fitness/metrics/trend/route");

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
      sessions.GET(get("/api/fitness/sessions"), emptyCtx),
      sessions.POST(
        write("/api/fitness/sessions", "POST", {
          occurredLocalDate: "2026-12-01",
          sets: [],
        }),
        emptyCtx,
      ),
      sessionItem.GET(get("/api/fitness/sessions/any-id"), idCtx),
      sessionItem.PATCH(
        write("/api/fitness/sessions/any-id", "PATCH", { notes: "x" }),
        idCtx,
      ),
      sessionItem.DELETE(write("/api/fitness/sessions/any-id", "DELETE"), idCtx),
      duplicate.POST(
        write("/api/fitness/sessions/any-id/duplicate", "POST", {
          occurredLocalDate: "2026-12-01",
        }),
        idCtx,
      ),
      exercises.GET(get("/api/fitness/exercises"), emptyCtx),
      exercises.POST(write("/api/fitness/exercises", "POST", { name: "深蹲" }), emptyCtx),
      metrics.GET(get("/api/fitness/metrics"), emptyCtx),
      metrics.POST(
        write("/api/fitness/metrics", "POST", {
          metricType: "WEIGHT",
          value: 70,
          unit: "kg",
          measuredLocalDate: "2026-12-01",
        }),
        emptyCtx,
      ),
      metricItem.DELETE(write("/api/fitness/metrics/any-id", "DELETE"), idCtx),
      trend.GET(get("/api/fitness/metrics/trend?metricType=WEIGHT"), emptyCtx),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      const payload = (await response.json()) as { code: string };
      expect(payload.code).toBe("UNAUTHENTICATED");
    }
  });
});
