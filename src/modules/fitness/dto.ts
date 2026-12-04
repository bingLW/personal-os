import { toLocalDate } from "@/lib/dates";
import {
  BODY_METRIC_TYPES,
  WEIGHT_UNITS,
  DISTANCE_UNITS,
  WORKOUT_TYPES,
  type BodyMetricType,
  type DistanceUnit,
  type WeightUnit,
  type WorkoutType,
} from "./schemas";
import { totalVolumeOf } from "./rules/workout";

/**
 * 健身领域 DTO（phase2-design.md §2.2 / §3.1）。
 *
 * 全部白名单化：只吐显式列出的字段，绝不把原始 Prisma 行直接返回。
 * 「发生在哪天」由服务端按 owner 时区派生 `occurredLocalDate` / `measuredLocalDate`，
 * 前端不读浏览器时区。
 */

// ---------------------------------------------------------------------------
// 源数据形状（结构化类型，仓储 select 与 Prisma 行都能直接传入）
// ---------------------------------------------------------------------------

export type WorkoutSessionSource = {
  id: string;
  workoutType: string;
  occurredAt: Date;
  durationMinutes: number | null;
  perceivedEffort: number | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkoutSetSource = {
  id: string;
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

/** 列表查询只取计数 / 容量所需的组字段，避免整表带出。 */
export type WorkoutSetSummarySource = {
  setOrder: number;
  weight: number | null;
  reps: number | null;
};

export type WorkoutSessionWithSetsSource = WorkoutSessionSource & {
  sets: readonly WorkoutSetSource[];
};

export type WorkoutSessionWithSummarySource = WorkoutSessionSource & {
  sets: readonly WorkoutSetSummarySource[];
};

export type ExerciseSource = {
  id: string;
  name: string;
  category: string | null;
  isCustom: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type BodyMetricSource = {
  id: string;
  metricType: string;
  value: number;
  unit: string;
  measuredAt: Date;
  method: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
};

// ---------------------------------------------------------------------------
// DTO 类型
// ---------------------------------------------------------------------------

export type WorkoutSessionDto = {
  id: string;
  workoutType: WorkoutType;
  occurredAt: string;
  occurredLocalDate: string;
  durationMinutes: number | null;
  perceivedEffort: number | null;
  notes: string | null;
  setsCount: number;
  totalVolume: number;
  createdAt: string;
  updatedAt: string;
};

export type WorkoutSetDto = {
  id: string;
  exerciseId: string | null;
  exerciseNameSnapshot: string;
  setOrder: number;
  weight: number | null;
  weightUnit: WeightUnit | null;
  reps: number | null;
  durationSeconds: number | null;
  distance: number | null;
  distanceUnit: DistanceUnit | null;
  notes: string | null;
};

export type WorkoutSessionDetailDto = WorkoutSessionDto & {
  /** 按 `setOrder` 升序排列的动作组。 */
  sets: WorkoutSetDto[];
};

export type ExerciseDto = {
  id: string;
  name: string;
  category: string | null;
  isCustom: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BodyMetricDto = {
  id: string;
  metricType: BodyMetricType;
  value: number;
  unit: string;
  measuredAt: string;
  measuredLocalDate: string;
  method: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BodyMetricTrendPointDto = {
  localDate: string;
  value: number;
};

// ---------------------------------------------------------------------------
// 映射函数
// ---------------------------------------------------------------------------

function toWorkoutType(value: string): WorkoutType {
  return (WORKOUT_TYPES as readonly string[]).includes(value) ? (value as WorkoutType) : "CUSTOM";
}

function toWeightUnit(value: string | null): WeightUnit | null {
  return value !== null && (WEIGHT_UNITS as readonly string[]).includes(value)
    ? (value as WeightUnit)
    : null;
}

function toDistanceUnit(value: string | null): DistanceUnit | null {
  return value !== null && (DISTANCE_UNITS as readonly string[]).includes(value)
    ? (value as DistanceUnit)
    : null;
}

function toBodyMetricType(value: string): BodyMetricType {
  return (BODY_METRIC_TYPES as readonly string[]).includes(value)
    ? (value as BodyMetricType)
    : "CUSTOM";
}

export function toWorkoutSessionDto(
  source: WorkoutSessionWithSummarySource,
  timeZone: string,
): WorkoutSessionDto {
  return {
    id: source.id,
    workoutType: toWorkoutType(source.workoutType),
    occurredAt: source.occurredAt.toISOString(),
    occurredLocalDate: toLocalDate(source.occurredAt, timeZone),
    durationMinutes: source.durationMinutes,
    perceivedEffort: source.perceivedEffort,
    notes: source.notes,
    setsCount: source.sets.length,
    totalVolume: totalVolumeOf(source.workoutType, source.sets),
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function toWorkoutSetDto(set: WorkoutSetSource): WorkoutSetDto {
  return {
    id: set.id,
    exerciseId: set.exerciseId,
    exerciseNameSnapshot: set.exerciseNameSnapshot,
    setOrder: set.setOrder,
    weight: set.weight,
    weightUnit: toWeightUnit(set.weightUnit),
    reps: set.reps,
    durationSeconds: set.durationSeconds,
    distance: set.distance,
    distanceUnit: toDistanceUnit(set.distanceUnit),
    notes: set.notes,
  };
}

export function toWorkoutSessionDetailDto(
  source: WorkoutSessionWithSetsSource,
  timeZone: string,
): WorkoutSessionDetailDto {
  return {
    ...toWorkoutSessionDto(source, timeZone),
    sets: source.sets.map((set) => toWorkoutSetDto(set)),
  };
}

export function toExerciseDto(source: ExerciseSource): ExerciseDto {
  return {
    id: source.id,
    name: source.name,
    category: source.category,
    isCustom: source.isCustom,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function toBodyMetricDto(source: BodyMetricSource, timeZone: string): BodyMetricDto {
  return {
    id: source.id,
    metricType: toBodyMetricType(source.metricType),
    value: source.value,
    unit: source.unit,
    measuredAt: source.measuredAt.toISOString(),
    measuredLocalDate: toLocalDate(source.measuredAt, timeZone),
    method: source.method,
    notes: source.notes,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function toBodyMetricTrendPoint(
  source: { measuredAt: Date; value: number },
  timeZone: string,
): BodyMetricTrendPointDto {
  return {
    localDate: toLocalDate(source.measuredAt, timeZone),
    value: source.value,
  };
}
