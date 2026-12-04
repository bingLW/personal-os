import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { localDayRange } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import {
  toWorkoutSessionDetailDto,
  toWorkoutSessionDto,
  type WorkoutSessionDetailDto,
  type WorkoutSessionDto,
} from "@/modules/fitness/dto";
import { assertSetOrders } from "@/modules/fitness/rules/workout";
import type {
  CreateWorkoutSessionInput,
  ExerciseSetInput,
  ListWorkoutSessionsQuery,
  UpdateWorkoutSessionInput,
} from "@/modules/fitness/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import { exerciseRepository } from "@/server/repositories/exercise-repository";
import {
  workoutRepository,
  type FitnessDb,
  type WorkoutSessionPatchData,
  type WorkoutSessionWriteData,
  type WorkoutSetWriteData,
} from "@/server/repositories/workout-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * WorkoutSession 服务（phase2-design.md §3.1 / T25）。
 *
 * 关键语义：
 * - 日期只收 `YYYY-MM-DD`，用 `endOfLocalDayUtc` 落到当日 23:59:59.999（owner 时区）；
 * - `create` / `update`（sets 整体替换）都在**单事务**内完成，失败整体回滚；
 * - 只抛 `AppError`：不存在 404、动作组序号/外键非法 400、动作库同名 409（见 exercise-service）。
 */
export type {
  CreateWorkoutSessionInput,
  ListWorkoutSessionsQuery,
  UpdateWorkoutSessionInput,
  WorkoutSessionDetailDto,
  WorkoutSessionDto,
};

/** 把一条组输入解析成写入数据：解析动作、写快照。 */
async function resolveSetRows(
  sets: readonly ExerciseSetInput[],
  db: FitnessDb,
): Promise<WorkoutSetWriteData[]> {
  const rows: WorkoutSetWriteData[] = [];

  for (const set of sets) {
    let exerciseId: string;
    let snapshot: string;

    if (set.exerciseId !== undefined) {
      const exercise = await exerciseRepository.findById(set.exerciseId, db);
      if (exercise === null) {
        throw AppError.validation("动作库里没有该动作", {
          fieldErrors: { sets: ["动作库里没有该动作"] },
          formErrors: [],
        });
      }
      exerciseId = exercise.id;
      snapshot = exercise.name;
    } else if (set.exerciseName !== undefined) {
      // 只给名称：按名称 upsert 动作库（isCustom=true），同名复用同一 exerciseId。
      const exercise = await exerciseRepository.upsertByName(set.exerciseName, db);
      exerciseId = exercise.id;
      snapshot = exercise.name;
    } else {
      throw AppError.validation("动作组缺少动作", {
        fieldErrors: { sets: ["动作组必须提供 exerciseId 或 exerciseName"] },
        formErrors: [],
      });
    }

    rows.push({
      exerciseId,
      exerciseNameSnapshot: snapshot,
      setOrder: set.setOrder,
      weight: set.weight ?? null,
      weightUnit: set.weightUnit ?? null,
      reps: set.reps ?? null,
      durationSeconds: set.durationSeconds ?? null,
      distance: set.distance ?? null,
      distanceUnit: set.distanceUnit ?? null,
      notes: set.notes ?? null,
    });
  }

  return rows;
}

/** 会话头部写入数据（日期 → 当日末刻的 UTC 时刻）。 */
function toWriteData(input: CreateWorkoutSessionInput, ctx: ServiceContext): WorkoutSessionWriteData {
  return {
    workoutType: input.workoutType,
    occurredAt: endOfLocalDayUtc(input.occurredLocalDate, ctx.timeZone),
    durationMinutes: input.durationMinutes ?? null,
    perceivedEffort: input.perceivedEffort ?? null,
    notes: input.notes ?? null,
  };
}

/** 把 update 入参中出现的头部字段收集成局部更新对象。 */
function toPatchData(
  patch: UpdateWorkoutSessionInput,
  ctx: ServiceContext,
): WorkoutSessionPatchData {
  const data: WorkoutSessionPatchData = {};
  if (patch.workoutType !== undefined) {
    data.workoutType = patch.workoutType;
  }
  if (patch.occurredLocalDate !== undefined) {
    data.occurredAt = endOfLocalDayUtc(patch.occurredLocalDate, ctx.timeZone);
  }
  if (patch.durationMinutes !== undefined) {
    data.durationMinutes = patch.durationMinutes;
  }
  if (patch.perceivedEffort !== undefined) {
    data.perceivedEffort = patch.perceivedEffort;
  }
  if (patch.notes !== undefined) {
    data.notes = patch.notes;
  }
  return data;
}

export const workoutService = {
  /** 新建：单事务写会话 + N 条动作组（动作名自动 upsert 动作库）。 */
  async create(
    input: CreateWorkoutSessionInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkoutSessionDetailDto> {
    assertSetOrders(input.sets);
    const header = toWriteData(input, ctx);

    const created = await ctx.prisma.$transaction(async (tx) => {
      const setRows = await resolveSetRows(input.sets, tx);
      return workoutRepository.createWithSets(header, setRows, tx);
    });

    return toWorkoutSessionDetailDto(created, ctx.timeZone);
  },

  /** 列表：类型 / 日期区间 / 分页；返回 `setsCount` 与 `totalVolume`。 */
  async list(
    query: ListWorkoutSessionsQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<WorkoutSessionDto>> {
    const conditions: Prisma.WorkoutSessionWhereInput[] = [];
    if (query.workoutType !== undefined) {
      conditions.push({ workoutType: query.workoutType });
    }

    // 日期区间走 localDayRange 的半开区间（左闭右开），DST 日自然得到 23h / 25h。
    if (query.fromLocalDate !== undefined || query.toLocalDate !== undefined) {
      const range: { occurredAt?: { gte?: Date; lt?: Date } } = {};
      if (query.fromLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          gte: localDayRange(query.fromLocalDate, ctx.timeZone).startUtc,
        };
      }
      if (query.toLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          lt: localDayRange(query.toLocalDate, ctx.timeZone).endUtcExclusive,
        };
      }
      conditions.push(range);
    }

    const page = await workoutRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((row) => toWorkoutSessionDto(row, ctx.timeZone)),
      meta: page.meta,
    };
  },

  /** 详情：含按 `setOrder` 升序的动作组。 */
  async getById(
    id: string,
    timeZone: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkoutSessionDetailDto> {
    const session = await workoutRepository.findById(id, ctx);
    if (session === null) {
      throw AppError.notFound("训练记录不存在");
    }
    return toWorkoutSessionDetailDto(session, timeZone);
  },

  /**
   * 更新：头部字段局部更新；`sets` 传入即**整体替换**（同事务删旧插新）。
   * 任何一步失败整体回滚——旧组仍在、头部改动也不生效（验收标准 §7 T25-4）。
   */
  async update(
    id: string,
    patch: UpdateWorkoutSessionInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkoutSessionDetailDto> {
    if (patch.sets !== undefined) {
      assertSetOrders(patch.sets);
    }
    const patchData = toPatchData(patch, ctx);

    const updated = await ctx.prisma.$transaction(async (tx) => {
      const current = await tx.workoutSession.findUnique({ where: { id }, select: { id: true } });
      if (current === null) {
        throw AppError.notFound("训练记录不存在");
      }
      if (Object.keys(patchData).length > 0) {
        await workoutRepository.updateHeader(id, patchData, tx);
      }
      if (patch.sets !== undefined) {
        const setRows = await resolveSetRows(patch.sets, tx);
        await workoutRepository.replaceSets(id, setRows, tx);
      }
      const detail = await workoutRepository.findDetailById(id, tx);
      if (detail === null) {
        throw AppError.internal("训练记录在事务内意外丢失");
      }
      return detail;
    });

    return toWorkoutSessionDetailDto(updated, ctx.timeZone);
  },

  /**
   * 硬删除：`exercise_set` 依赖 schema 的 `onDelete: Cascade` 级联清空，
   * 这里**不手动删组、也不改软删**（决策 D6）。
   */
  async remove(
    id: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ id: string }> {
    return ctx.prisma.$transaction(async (tx) => {
      const current = await tx.workoutSession.findUnique({ where: { id }, select: { id: true } });
      if (current === null) {
        throw AppError.notFound("训练记录不存在");
      }
      await workoutRepository.delete(id, tx);
      return { id };
    });
  },

  /** 复制历史训练到指定日期：新会话 id 不同，组数与快照原样带过来，原会话不动。 */
  async duplicate(
    id: string,
    occurredLocalDate: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkoutSessionDetailDto> {
    const source = await workoutRepository.findDetailById(id, ctx.prisma);
    if (source === null) {
      throw AppError.notFound("训练记录不存在");
    }

    const header: WorkoutSessionWriteData = {
      workoutType: source.workoutType,
      occurredAt: endOfLocalDayUtc(occurredLocalDate, ctx.timeZone),
      durationMinutes: source.durationMinutes,
      perceivedEffort: source.perceivedEffort,
      notes: source.notes,
    };

    // 快照原样带过来：动作库之后改名 / 删除都不影响这条历史副本。
    const sets: WorkoutSetWriteData[] = source.sets.map((set) => ({
      exerciseId: set.exerciseId,
      exerciseNameSnapshot: set.exerciseNameSnapshot,
      setOrder: set.setOrder,
      weight: set.weight,
      weightUnit: set.weightUnit,
      reps: set.reps,
      durationSeconds: set.durationSeconds,
      distance: set.distance,
      distanceUnit: set.distanceUnit,
      notes: set.notes,
    }));

    const created = await workoutRepository.createWithSets(header, sets, ctx.prisma);
    return toWorkoutSessionDetailDto(created, ctx.timeZone);
  },
};
