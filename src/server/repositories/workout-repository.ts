import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { pageOffset, type PageMeta } from "@/lib/pagination";
import type { ServiceContext } from "@/server/services/context";

/**
 * WorkoutSession 数据访问层（phase2-design.md §3.1 / T25）。
 *
 * - 显式列字段，无规则；事务由服务层用 `ctx.prisma.$transaction` 开启后把 `tx` 传进来。
 * - 列表只带"计数 / 容量"所需的组字段；详情按 `setOrder` 升序带完整组。
 * - `exercise_set` 的删除靠 schema 的 `onDelete: Cascade`，这里不手动删组。
 */

/** 仓储可用的 Prisma 客户端：全局单例或事务客户端。 */
export type FitnessDb = PrismaClient | Prisma.TransactionClient;

const WORKOUT_SET_SELECT = {
  id: true,
  exerciseId: true,
  exerciseNameSnapshot: true,
  setOrder: true,
  weight: true,
  weightUnit: true,
  reps: true,
  durationSeconds: true,
  distance: true,
  distanceUnit: true,
  notes: true,
} as const satisfies Prisma.ExerciseSetSelect;

const WORKOUT_SESSION_BASE_SELECT = {
  id: true,
  workoutType: true,
  occurredAt: true,
  durationMinutes: true,
  perceivedEffort: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WorkoutSessionSelect;

/** 列表：组只取容量计算所需字段。 */
const WORKOUT_SESSION_LIST_SELECT = {
  ...WORKOUT_SESSION_BASE_SELECT,
  sets: { select: { setOrder: true, weight: true, reps: true } },
} as const satisfies Prisma.WorkoutSessionSelect;

/** 详情：完整组，按组号升序。 */
const WORKOUT_SESSION_DETAIL_SELECT = {
  ...WORKOUT_SESSION_BASE_SELECT,
  sets: { select: WORKOUT_SET_SELECT, orderBy: { setOrder: "asc" } },
} as const satisfies Prisma.WorkoutSessionSelect;

export type WorkoutSessionRow = Prisma.WorkoutSessionGetPayload<{
  select: typeof WORKOUT_SESSION_BASE_SELECT;
}>;

export type WorkoutSessionListRow = Prisma.WorkoutSessionGetPayload<{
  select: typeof WORKOUT_SESSION_LIST_SELECT;
}>;

export type WorkoutSessionDetailRow = Prisma.WorkoutSessionGetPayload<{
  select: typeof WORKOUT_SESSION_DETAIL_SELECT;
}>;

/** 会话头部写入数据（occurredAt 已由服务层换算成 UTC 时刻）。 */
export type WorkoutSessionWriteData = {
  workoutType: string;
  occurredAt: Date;
  durationMinutes: number | null;
  perceivedEffort: number | null;
  notes: string | null;
};

/** 头部局部更新：只包含调用方要改的字段。 */
export type WorkoutSessionPatchData = {
  workoutType?: string;
  occurredAt?: Date;
  durationMinutes?: number;
  perceivedEffort?: number;
  notes?: string;
};

/** 单条动作组写入数据（`exerciseNameSnapshot` 由服务层生成）。 */
export type WorkoutSetWriteData = {
  exerciseId: string | null;
  exerciseNameSnapshot: string;
  setOrder: number;
  weight: number | null;
  weightUnit: string | null;
  reps: number | null;
  durationSeconds: number | null;
  distance: number | null;
  distanceUnit: string | null;
  notes: string | null;
};

export const workoutRepository = {
  async findPage(
    where: Prisma.WorkoutSessionWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<{ items: WorkoutSessionListRow[]; meta: PageMeta }> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.workoutSession.findMany({
        where,
        select: WORKOUT_SESSION_LIST_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.workoutSession.count({ where }),
    ]);
    return {
      items: rows,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  },

  async findById(id: string, ctx: ServiceContext): Promise<WorkoutSessionDetailRow | null> {
    return ctx.prisma.workoutSession.findUnique({
      where: { id },
      select: WORKOUT_SESSION_DETAIL_SELECT,
    });
  },

  /** 详情查询（可传入事务客户端，供 update 事务内回读最新状态）。 */
  async findDetailById(id: string, db: FitnessDb): Promise<WorkoutSessionDetailRow | null> {
    return db.workoutSession.findUnique({
      where: { id },
      select: WORKOUT_SESSION_DETAIL_SELECT,
    });
  },

  /** 单事务内写入会话头部 + N 条动作组（嵌套 create 由 Prisma 内部保证原子）。 */
  async createWithSets(
    header: WorkoutSessionWriteData,
    sets: readonly WorkoutSetWriteData[],
    db: FitnessDb,
  ): Promise<WorkoutSessionDetailRow> {
    return db.workoutSession.create({
      data: {
        workoutType: header.workoutType,
        occurredAt: header.occurredAt,
        durationMinutes: header.durationMinutes,
        perceivedEffort: header.perceivedEffort,
        notes: header.notes,
        sets: { create: sets.map((set) => ({ ...set })) },
      },
      select: WORKOUT_SESSION_DETAIL_SELECT,
    });
  },

  /** 更新头部字段（只在事务内调用）。 */
  async updateHeader(
    id: string,
    data: WorkoutSessionPatchData,
    db: FitnessDb,
  ): Promise<WorkoutSessionRow> {
    return db.workoutSession.update({
      where: { id },
      data: {
        ...(data.workoutType === undefined ? {} : { workoutType: data.workoutType }),
        ...(data.occurredAt === undefined ? {} : { occurredAt: data.occurredAt }),
        ...(data.durationMinutes === undefined ? {} : { durationMinutes: data.durationMinutes }),
        ...(data.perceivedEffort === undefined
          ? {}
          : { perceivedEffort: data.perceivedEffort }),
        ...(data.notes === undefined ? {} : { notes: data.notes }),
      },
      select: WORKOUT_SESSION_BASE_SELECT,
    });
  },

  /**
   * 整体替换动作组（只在事务内调用）：先删旧组再插新组。
   * 任何一步失败，事务回滚后旧组仍在（验收标准 §7 T25-4）。
   */
  async replaceSets(
    sessionId: string,
    sets: readonly WorkoutSetWriteData[],
    db: FitnessDb,
  ): Promise<void> {
    await db.exerciseSet.deleteMany({ where: { sessionId } });
    if (sets.length > 0) {
      await db.exerciseSet.createMany({
        data: sets.map((set) => ({ ...set, sessionId })),
      });
    }
  },

  async delete(id: string, db: FitnessDb): Promise<{ id: string }> {
    return db.workoutSession.delete({ where: { id }, select: { id: true } });
  },
};
