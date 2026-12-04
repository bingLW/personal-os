import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import {
  createBodyMetricSchema,
  createWorkoutSessionSchema,
  listBodyMetricsQuerySchema,
  listWorkoutSessionsQuerySchema,
  updateWorkoutSessionSchema,
} from "@/modules/fitness/schemas";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { workoutService } from "@/server/services/workout-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T25 健身服务与 API —— 独立验证套件（长期回归用例，非一次性脚本）。
 *
 * 与 `fitness-service.test.ts` 的分工：那一份覆盖主链路，这一份专门补
 * ① **删旧组之后再失败**的故障注入回滚（证明 `deleteMany` 也在事务内，光读代码看不出来）；
 * ② `totalVolume` 缺 weight / reps 的跳过规则与非力量训练恒 0；
 * ③ 健身流水零审计；④ 分页上限与 `meta`；⑤ 跨日时区与趋势排序。
 *
 * 隔离：与 `fitness-service.test.ts` 一样用 `createTestDatabase()`（`/tmp` 下的临时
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

/**
 * 故障注入：包一层 `PrismaClient`，让事务内指定的 `model.operation` 抛错。
 *
 * 目的只有一个：**验证「删完旧组再失败」时旧组与头部改动仍整体回滚**。
 * `replaceSets` 是「先 `deleteMany` 再 `createMany`」，如果删旧组不在事务里，
 * 那么插入失败就会留下一个空训练——这正是要防的回归。
 *
 * 隔离性：返回的是一个**新对象**，只在单个用例里通过 `{ ...ctxSh, prisma }`
 * 构造局部 ctx 使用，用例结束即丢弃；不改 `db.prisma` 本身，也不影响其它用例。
 * 顺带用 `trace` 记录真实调用顺序，便于断言「先 update 头部 → 再 deleteMany → 才 createMany」。
 */
function prismaWithFault(
  base: PrismaClient,
  fault: { model: string; operation: string },
  trace: string[] = [],
): PrismaClient {
  const wrapTx = (tx: unknown): unknown =>
    new Proxy(tx as Record<string | symbol, unknown>, {
      get(target, modelKey) {
        const model = target[modelKey];
        if (typeof modelKey !== "string" || typeof model !== "object" || model === null) {
          const value = model;
          return typeof value === "function" ? value.bind(target) : value;
        }
        return new Proxy(model as Record<string, unknown>, {
          get(modelTarget, opKey) {
            const op = modelTarget[opKey as string];
            if (typeof op !== "function") {
              return op;
            }
            return async (...args: unknown[]) => {
              trace.push(`${modelKey}.${String(opKey)}`);
              if (modelKey === fault.model && opKey === fault.operation) {
                throw new Error(`QA 注入故障：${fault.model}.${fault.operation}`);
              }
              return (op as (...a: unknown[]) => unknown).apply(modelTarget, args);
            };
          },
        });
      },
    });

  return new Proxy(base as unknown as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key === "$transaction") {
        return async (fn: (tx: unknown) => Promise<unknown>, opts?: unknown) =>
          (target.$transaction as (...a: unknown[]) => unknown)(
            async (tx: unknown) => fn(wrapTx(tx)),
            opts,
          );
      }
      const value = target[key];
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as PrismaClient;
}

describe("§7-1 建训练（3 组）", () => {
  it("会话 1 行 + exercise_set 3 行，setOrder 连续，快照已写", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        workoutType: "STRENGTH",
        occurredLocalDate: "2026-12-03",
        durationMinutes: 45,
        perceivedEffort: 7,
        sets: [
          { exerciseName: "QA深蹲", setOrder: 1, weight: 60, reps: 5 },
          { exerciseName: "QA深蹲", setOrder: 2, weight: 70, reps: 5 },
          { exerciseName: "QA卧推", setOrder: 3, weight: 40, reps: 8 },
        ],
      }),
      ctxSh,
    );

    expect(await db.prisma.workoutSession.count({ where: { id: created.id } })).toBe(1);
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(3);
    const rows = await db.prisma.exerciseSet.findMany({
      where: { sessionId: created.id },
      orderBy: { setOrder: "asc" },
    });
    expect(rows.map((row) => row.setOrder)).toEqual([1, 2, 3]);
    expect(rows.map((row) => row.exerciseNameSnapshot)).toEqual(["QA深蹲", "QA深蹲", "QA卧推"]);
    expect(created.setsCount).toBe(3);
    // 60*5 + 70*5 + 40*8 = 970
    expect(created.totalVolume).toBe(970);
  });
});

describe("§7-2 只传 exerciseName → 动作库 upsert", () => {
  it("自动建动作库 isCustom=true；连建两次同名只留 1 行且复用同一 exerciseId", async () => {
    const name = `QA划船-${randomUUID().slice(0, 8)}`;
    const first = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-04",
        sets: [
          { exerciseName: name, setOrder: 1, weight: 50, reps: 10 },
          { exerciseName: name, setOrder: 2, weight: 55, reps: 10 },
        ],
      }),
      ctxSh,
    );
    const second = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-05",
        sets: [{ exerciseName: name, setOrder: 1, weight: 60, reps: 10 }],
      }),
      ctxSh,
    );

    const exercises = await db.prisma.exercise.findMany({ where: { name } });
    expect(exercises).toHaveLength(1);
    expect(exercises[0]!.isCustom).toBe(true);

    const ids = [...first.sets, ...second.sets].map((set) => set.exerciseId);
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toBe(exercises[0]!.id);
  });
});

describe("§7-3 setOrder 重复 / perceivedEffort=11 → 400", () => {
  it("setOrder 重复 → 400 + details.fieldErrors.sets", async () => {
    const error = await workoutService
      .create(
        createWorkoutSessionSchema.parse({
          occurredLocalDate: "2026-12-06",
          sets: [
            { exerciseName: "QA引体", setOrder: 1 },
            { exerciseName: "QA引体", setOrder: 1 },
          ],
        }),
        ctxSh,
      )
      .catch((caught: unknown) => caught);

    expect((error as AppError).code).toBe("VALIDATION_FAILED");
    expect((error as AppError).status).toBe(400);
    expect(fieldErrorsOf(error).sets).toBeDefined();
    expect(fieldErrorsOf(error).sets!.length).toBeGreaterThan(0);
  });

  it("perceivedEffort=11 被 schema 拒绝（400 前置）", () => {
    const result = createWorkoutSessionSchema.safeParse({
      occurredLocalDate: "2026-12-06",
      perceivedEffort: 11,
      sets: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("§7-4 改训练时 sets 整体替换（含事务回滚，实测）", () => {
  it("旧组真删、新组写入", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-07",
        sets: [
          { exerciseName: "QA推举", setOrder: 1, weight: 30, reps: 10 },
          { exerciseName: "QA推举", setOrder: 2, weight: 30, reps: 10 },
        ],
      }),
      ctxSh,
    );
    const oldIds = created.sets.map((set) => set.id);

    const updated = await workoutService.update(
      created.id,
      updateWorkoutSessionSchema.parse({
        sets: [{ exerciseName: "QA推举", setOrder: 1, weight: 35, reps: 8 }],
      }),
      ctxSh,
    );

    expect(updated.sets).toHaveLength(1);
    expect(updated.sets[0]!.weight).toBe(35);
    expect(await db.prisma.exerciseSet.count({ where: { id: { in: oldIds } } })).toBe(0);
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(1);
  });

  it("第 2 组给不存在的 exerciseId → 400，旧组仍在、头部改动不生效", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-08",
        notes: "原始备注",
        sets: [
          { exerciseName: "QA硬拉", setOrder: 1, weight: 100, reps: 3 },
          { exerciseName: "QA硬拉", setOrder: 2, weight: 100, reps: 3 },
        ],
      }),
      ctxSh,
    );
    const oldIds = created.sets.map((set) => set.id);

    const error = await workoutService
      .update(
        created.id,
        updateWorkoutSessionSchema.parse({
          notes: "不该生效",
          durationMinutes: 99,
          sets: [
            { exerciseName: "QA硬拉", setOrder: 1, weight: 110, reps: 3 },
            { exerciseId: randomUUID(), setOrder: 2 }, // ← 第 2 组指向不存在的动作
          ],
        }),
        ctxSh,
      )
      .catch((caught: unknown) => caught);

    expect((error as AppError).code).toBe("VALIDATION_FAILED");
    expect((error as AppError).status).toBe(400);

    const after = await workoutService.getById(created.id, "Asia/Shanghai", ctxSh);
    expect(after.notes).toBe("原始备注");
    expect(after.durationMinutes).toBeNull();
    expect(after.sets.map((set) => set.id)).toEqual(oldIds);
    expect(after.sets.map((set) => set.weight)).toEqual([100, 100]);
  });

  it("删完旧组再失败时，旧组与头部改动都回滚（故障注入）", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-09",
        notes: "注入前",
        sets: [
          { exerciseName: "QA弯举", setOrder: 1, weight: 15, reps: 12 },
          { exerciseName: "QA弯举", setOrder: 2, weight: 15, reps: 12 },
        ],
      }),
      ctxSh,
    );
    const oldIds = created.sets.map((set) => set.id);

    const trace: string[] = [];
    const faultyCtx: ServiceContext = {
      ...ctxSh,
      prisma: prismaWithFault(db.prisma, { model: "exerciseSet", operation: "createMany" }, trace),
    };

    const error = await workoutService
      .update(
        created.id,
        updateWorkoutSessionSchema.parse({
          notes: "注入后",
          sets: [{ exerciseName: "QA弯举", setOrder: 1, weight: 20, reps: 12 }],
        }),
        faultyCtx,
      )
      .catch((caught: unknown) => caught);

    // 注入的是普通 Error → 归一为 INTERNAL，但关键是 DB 状态
    expect(error).toBeInstanceOf(Error);

    // 证明故障发生在"改头部 + 删旧组"之后：顺序必须是 update → deleteMany → createMany(抛错)
    expect(trace).toEqual([
      "workoutSession.findUnique",
      "workoutSession.update", // 头部先改（事务内）
      "exercise.findUnique", // 动作名 upsert 回查
      "exerciseSet.deleteMany", // 旧组先删（事务内）
      "exerciseSet.createMany", // 插入新组时注入故障
    ]);

    const after = await workoutService.getById(created.id, "Asia/Shanghai", ctxSh);
    expect(after.notes).toBe("注入前");
    expect(after.sets.map((set) => set.id)).toEqual(oldIds);
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(2);
  });
});

describe("§7-5 删除会话级联清空 exercise_set", () => {
  it("删除后 session 不存在、exercise_set 计数 0", async () => {
    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-10",
        sets: [
          { exerciseName: "QA深蹲", setOrder: 1, weight: 80, reps: 5 },
          { exerciseName: "QA深蹲", setOrder: 2, weight: 80, reps: 5 },
        ],
      }),
      ctxSh,
    );

    await workoutService.remove(created.id, ctxSh);

    expect(await db.prisma.workoutSession.findUnique({ where: { id: created.id } })).toBeNull();
    expect(await db.prisma.exerciseSet.count({ where: { sessionId: created.id } })).toBe(0);
  });
});

describe("§7-6 复制训练", () => {
  it("新会话 id 不同、组数与快照一致；原会话 sets 与 updatedAt 不变", async () => {
    const source = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-11",
        durationMinutes: 30,
        sets: [
          { exerciseName: "QA深蹲", setOrder: 1, weight: 60, reps: 5 },
          { exerciseName: "QA卧推", setOrder: 2, weight: 40, reps: 8 },
        ],
      }),
      ctxSh,
    );
    const before = await db.prisma.workoutSession.findUniqueOrThrow({
      where: { id: source.id },
    });
    const beforeSets = await db.prisma.exerciseSet.findMany({
      where: { sessionId: source.id },
      orderBy: { setOrder: "asc" },
    });

    const copy = await workoutService.duplicate(source.id, "2026-12-12", ctxSh);

    expect(copy.id).not.toBe(source.id);
    expect(copy.occurredLocalDate).toBe("2026-12-12");
    expect(copy.sets.map((set) => set.exerciseNameSnapshot)).toEqual(
      beforeSets.map((row) => row.exerciseNameSnapshot),
    );
    expect(copy.sets.map((set) => set.id)).not.toEqual(beforeSets.map((row) => row.id));

    const after = await db.prisma.workoutSession.findUniqueOrThrow({ where: { id: source.id } });
    const afterSets = await db.prisma.exerciseSet.findMany({
      where: { sessionId: source.id },
      orderBy: { setOrder: "asc" },
    });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(afterSets).toEqual(beforeSets);
  });

  it("动作库改名不影响历史快照（复制仍取改名前的名字）", async () => {
    const name = `QA快照-${randomUUID().slice(0, 8)}`;
    const source = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-13",
        sets: [{ exerciseName: name, setOrder: 1, weight: 20, reps: 10 }],
      }),
      ctxSh,
    );
    const exerciseId = source.sets[0]!.exerciseId!;

    // 直接改名动作库，历史快照列不应变化
    await db.prisma.exercise.update({ where: { id: exerciseId }, data: { name: `${name}-改名` } });

    const copy = await workoutService.duplicate(source.id, "2026-12-14", ctxSh);
    expect(copy.sets[0]!.exerciseNameSnapshot).toBe(name);
    const origin = await workoutService.getById(source.id, "Asia/Shanghai", ctxSh);
    expect(origin.sets[0]!.exerciseNameSnapshot).toBe(name);
  });
});

describe("§7-7 身体指标筛选与趋势时区", () => {
  it("按类型 + 日期区间筛选；趋势升序；localDate 按 owner 时区（跨日）", async () => {
    const tag = randomUUID().slice(0, 8);
    // 上海时区：12-01 / 12-05；纽约时区：同一天 12-01
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WAIST",
        value: 81,
        unit: "cm",
        measuredLocalDate: "2026-12-01",
        method: tag,
      }),
      ctxSh,
    );
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WAIST",
        value: 79,
        unit: "cm",
        measuredLocalDate: "2026-12-05",
        method: tag,
      }),
      ctxSh,
    );

    const ranged = await bodyMetricService.list(
      {
        metricType: "WAIST",
        fromLocalDate: "2026-12-02",
        toLocalDate: "2026-12-06",
        page: 1,
        pageSize: 50,
      },
      ctxSh,
    );
    expect(ranged.items.every((item) => item.metricType === "WAIST")).toBe(true);
    expect(ranged.items.map((item) => item.measuredLocalDate)).toContain("2026-12-05");
    expect(ranged.items.map((item) => item.measuredLocalDate)).not.toContain("2026-12-01");

    // 跨日：纽约当地 12-01 23:59:59.999 = UTC 12-02 04:59:59.999
    const nyMetric = await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "CHEST",
        value: 101,
        unit: "cm",
        measuredLocalDate: "2026-12-01",
      }),
      ctxNy,
    );
    expect(nyMetric.measuredAt).toBe("2026-12-02T04:59:59.999Z");
    expect(nyMetric.measuredLocalDate).toBe("2026-12-01");

    const trend = await bodyMetricService.trend("CHEST", ctxNy);
    const dates = trend.map((point) => point.localDate);
    expect(dates).toEqual([...dates].sort());
    expect(dates.every((date) => date !== "2026-12-02")).toBe(true);

    const trendSh = await bodyMetricService.trend("WAIST", ctxSh);
    const shDates = trendSh.map((point) => point.localDate);
    expect(shDates).toEqual([...shDates].sort());
  });

  it("乱序写入后趋势仍按 measuredAt 升序（不是插入序），且跨日 localDate 不偏移", async () => {
    const tag = randomUUID().slice(0, 8);
    // 先写 12-20，再写 12-10：若按插入序返回就是错序
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "CUSTOM",
        value: 2,
        unit: "u",
        measuredLocalDate: "2026-12-20",
        method: tag,
      }),
      ctxNy,
    );
    await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "CUSTOM",
        value: 1,
        unit: "u",
        measuredLocalDate: "2026-12-10",
        method: tag,
      }),
      ctxNy,
    );

    const trend = await bodyMetricService.trend("CUSTOM", ctxNy);
    const dates = trend.map((point) => point.localDate);
    expect(dates).toEqual([...dates].sort());
    expect(dates).toContain("2026-12-10");
    expect(dates).toContain("2026-12-20");
    // 纽约当地 12-10 23:59:59.999 = UTC 12-11 04:59:59.999，回算必须是 12-10
    const rows = await db.prisma.bodyMetric.findMany({
      where: { metricType: "CUSTOM" },
      orderBy: { measuredAt: "asc" },
    });
    expect(rows.map((row) => row.measuredAt.toISOString())).toEqual([
      "2026-12-11T04:59:59.999Z",
      "2026-12-21T04:59:59.999Z",
    ]);
  });
});

describe("补充-9 totalVolume 口径", () => {
  it("总容量只算力量训练：Σ(weight×reps)，缺 weight 或 reps 的组跳过，其它类型恒 0", async () => {
    const strength = await workoutService.create(
      createWorkoutSessionSchema.parse({
        workoutType: "STRENGTH",
        occurredLocalDate: "2026-12-13",
        sets: [
          { exerciseName: "QA容量", setOrder: 1, weight: 20, reps: 10 }, // 200
          { exerciseName: "QA容量", setOrder: 2, weight: 20 }, // 缺 reps → 跳过
          { exerciseName: "QA容量", setOrder: 3, reps: 10 }, // 缺 weight → 跳过
          { exerciseName: "QA容量", setOrder: 4, weight: 30, reps: 10 }, // 300
          { exerciseName: "QA跑步", setOrder: 5, durationSeconds: 600, distance: 2 }, // 跳过
        ],
      }),
      ctxSh,
    );
    expect(strength.totalVolume).toBe(500);

    for (const workoutType of ["CARDIO", "CYCLING", "CUSTOM"] as const) {
      const other = await workoutService.create(
        createWorkoutSessionSchema.parse({
          workoutType,
          occurredLocalDate: "2026-12-14",
          sets: [{ exerciseName: "QA有氧", setOrder: 1, weight: 50, reps: 10 }],
        }),
        ctxSh,
      );
      expect(other.totalVolume).toBe(0);
      const listed = await workoutService.list(
        {
          workoutType,
          fromLocalDate: "2026-12-14",
          toLocalDate: "2026-12-14",
          page: 1,
          pageSize: 10,
        },
        ctxSh,
      );
      expect(listed.items.every((item) => item.totalVolume === 0)).toBe(true);
    }
  });
});

describe("补充-10 日期语义", () => {
  it("Asia/Shanghai 同日 15:59:59.999Z；America/New_York 次日 04:59:59.999Z；DTO 日期不偏移", async () => {
    const sh = await workoutService.create(
      createWorkoutSessionSchema.parse({ occurredLocalDate: "2026-12-15" }),
      ctxSh,
    );
    expect(sh.occurredAt).toBe("2026-12-15T15:59:59.999Z");
    expect(sh.occurredLocalDate).toBe("2026-12-15");

    const ny = await workoutService.create(
      createWorkoutSessionSchema.parse({ occurredLocalDate: "2026-12-15" }),
      ctxNy,
    );
    expect(ny.occurredAt).toBe("2026-12-16T04:59:59.999Z");
    expect(ny.occurredLocalDate).toBe("2026-12-15");
  });
});

describe("补充-11 分页", () => {
  it("pageSize 超过 100 被拒；meta 的 total / totalPages 与库内条数一致", async () => {
    expect(listWorkoutSessionsQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(listWorkoutSessionsQuerySchema.safeParse({ pageSize: 100 }).success).toBe(true);
    expect(listBodyMetricsQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);

    const pageSize = 2;
    const total = await db.prisma.workoutSession.count();
    const page1 = await workoutService.list({ page: 1, pageSize }, ctxSh);
    expect(page1.meta.pageSize).toBe(pageSize);
    expect(page1.meta.total).toBe(total);
    expect(page1.meta.totalPages).toBe(Math.ceil(total / pageSize));
    expect(page1.items.length).toBeLessThanOrEqual(pageSize);
  });
});

describe("补充-13 健身流水不写审计", () => {
  it("健身流水不写审计（建/改/删会话与指标后 audit_event 计数不变）", async () => {
    const before = await db.prisma.auditEvent.count();

    const created = await workoutService.create(
      createWorkoutSessionSchema.parse({
        occurredLocalDate: "2026-12-16",
        sets: [{ exerciseName: "QA审计", setOrder: 1, weight: 10, reps: 10 }],
      }),
      ctxSh,
    );
    await workoutService.update(
      created.id,
      updateWorkoutSessionSchema.parse({ notes: "改" }),
      ctxSh,
    );
    await workoutService.remove(created.id, ctxSh);

    const metric = await bodyMetricService.create(
      createBodyMetricSchema.parse({
        metricType: "WEIGHT",
        value: 70,
        unit: "kg",
        measuredLocalDate: "2026-12-16",
      }),
      ctxSh,
    );
    await bodyMetricService.remove(metric.id, ctxSh);

    expect(await db.prisma.auditEvent.count()).toBe(before);
  });
});

describe("补充-14 exerciseNameSnapshot 客户端不可传", () => {
  it("客户端传 exerciseNameSnapshot 被 strict 拒绝（快照只能服务端写）", () => {
    const result = createWorkoutSessionSchema.safeParse({
      occurredLocalDate: "2026-12-17",
      sets: [{ exerciseName: "QA深蹲", setOrder: 1, exerciseNameSnapshot: "伪造" }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.code === "unrecognized_keys")).toBe(true);
    }
  });
});
