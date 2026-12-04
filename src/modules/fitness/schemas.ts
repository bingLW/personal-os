import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { idSchema, localDateSchema } from "@/modules/work/schemas/common";

/**
 * 健身领域枚举常量、默认单位与请求 schema（phase2-design.md §2 / §3.1 / T25）。
 *
 * - SQLite 无原生 enum，取值由这里的常量在应用层约束，DTO 与 UI 共用中文标签。
 * - `exerciseNameSnapshot` **不接受**客户端传入：它由服务端根据动作库或输入名写入，
 *   用来保证"动作库改名 / 删除不影响历史训练展示"。
 * - 所有对象都 `.strict()`：未知字段直接 400，绝不静默丢弃。
 */

// ---------------------------------------------------------------------------
// 枚举与标签
// ---------------------------------------------------------------------------

export const WORKOUT_TYPES = ["STRENGTH", "CARDIO", "CYCLING", "CUSTOM"] as const;
export type WorkoutType = (typeof WORKOUT_TYPES)[number];

export const WORKOUT_TYPE_LABELS: Record<WorkoutType, string> = {
  STRENGTH: "力量",
  CARDIO: "有氧",
  CYCLING: "骑行",
  CUSTOM: "自定义",
};

/** 主观强度区间（1–10），与 `perceivedEffort` 列语义一致。 */
export const PERCEIVED_EFFORT_RANGE = [1, 10] as const;
export const PERCEIVED_EFFORT_MIN = PERCEIVED_EFFORT_RANGE[0];
export const PERCEIVED_EFFORT_MAX = PERCEIVED_EFFORT_RANGE[1];

export const WEIGHT_UNITS = ["kg", "lb"] as const;
export type WeightUnit = (typeof WEIGHT_UNITS)[number];

export const DISTANCE_UNITS = ["km", "mi", "m"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

export const BODY_METRIC_TYPES = ["WEIGHT", "BODY_FAT", "WAIST", "CHEST", "CUSTOM"] as const;
export type BodyMetricType = (typeof BODY_METRIC_TYPES)[number];

export const BODY_METRIC_TYPE_LABELS: Record<BodyMetricType, string> = {
  WEIGHT: "体重",
  BODY_FAT: "体脂率",
  WAIST: "腰围",
  CHEST: "胸围",
  CUSTOM: "自定义",
};

/**
 * 单位默认值（决策 D2）：schema 没有"用户偏好单位"列，因此由应用层给出默认值，
 * 表单默认选中，用户可逐条切换。**不新增配置列。**
 */
export const DEFAULT_WEIGHT_UNIT: WeightUnit = "kg";
export const DEFAULT_DISTANCE_UNIT: DistanceUnit = "km";

/** 身体指标的推荐单位（仅给 UI 预填，不做白名单，用户可自定义）。 */
export const DEFAULT_BODY_METRIC_UNITS: Record<BodyMetricType, string> = {
  WEIGHT: "kg",
  BODY_FAT: "%",
  WAIST: "cm",
  CHEST: "cm",
  CUSTOM: "",
};

/** 单个会话内的动作组序号范围（也是 `setOrder` 上限）。 */
export const SET_ORDER_MIN = 1;
export const SET_ORDER_MAX = 100;

// ---------------------------------------------------------------------------
// 动作组输入
// ---------------------------------------------------------------------------

/**
 * 单条动作组输入。
 *
 * `exerciseId` 与 `exerciseName` **二选一**：给了 `exerciseId` 用库里动作；
 * 只给 `exerciseName` 则按名称 upsert 动作库（`isCustom: true`）。两者都给时以
 * `exerciseId` 为准，但仍写快照。`exerciseNameSnapshot` 由服务端生成，此处不可传。
 */
export const exerciseSetInputSchema = z
  .object({
    exerciseId: z.uuid("exerciseId 必须是 UUID").optional(),
    exerciseName: z.string().trim().min(1, "动作名称不能为空").max(80).optional(),
    setOrder: z.number().int().min(SET_ORDER_MIN).max(SET_ORDER_MAX),
    weight: z.number().min(0).optional(),
    weightUnit: z.enum(WEIGHT_UNITS).optional(),
    reps: z.number().int().min(1).max(1000).optional(),
    durationSeconds: z.number().int().min(0).max(86_400).optional(),
    distance: z.number().min(0).optional(),
    distanceUnit: z.enum(DISTANCE_UNITS).optional(),
    notes: z.string().max(500).optional(),
  })
  .strict()
  .refine(
    (value) => value.exerciseId !== undefined || value.exerciseName !== undefined,
    { path: ["exerciseName"], message: "动作组必须提供 exerciseId 或 exerciseName" },
  );

export type ExerciseSetInput = z.infer<typeof exerciseSetInputSchema>;

// ---------------------------------------------------------------------------
// 训练会话
// ---------------------------------------------------------------------------

/**
 * 新建训练会话。
 *
 * 日期只收 `YYYY-MM-DD`（owner 时区），服务端用 `endOfLocalDayUtc` 转成当日
 * 23:59:59.999 的 UTC 时刻落库；**禁止** `new Date("YYYY-MM-DD")`（会按 UTC 午夜解析）。
 */
export const createWorkoutSessionSchema = z
  .object({
    workoutType: z.enum(WORKOUT_TYPES).default("STRENGTH"),
    occurredLocalDate: localDateSchema,
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    perceivedEffort: z
      .number()
      .int()
      .min(PERCEIVED_EFFORT_MIN)
      .max(PERCEIVED_EFFORT_MAX)
      .optional(),
    notes: z.string().max(1000).optional(),
    sets: z.array(exerciseSetInputSchema).max(SET_ORDER_MAX).default([]),
  })
  .strict();

export type CreateWorkoutSessionInput = z.infer<typeof createWorkoutSessionSchema>;

/**
 * 更新训练会话：只改头部字段可省略；`sets` 若传入则**整体替换**（删旧插新）。
 * `occurredLocalDate` 重新落库时同样是"当日 23:59:59.999"。
 */
export const updateWorkoutSessionSchema = z
  .object({
    workoutType: z.enum(WORKOUT_TYPES).optional(),
    occurredLocalDate: localDateSchema.optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    perceivedEffort: z
      .number()
      .int()
      .min(PERCEIVED_EFFORT_MIN)
      .max(PERCEIVED_EFFORT_MAX)
      .optional(),
    notes: z.string().max(1000).optional(),
    sets: z.array(exerciseSetInputSchema).max(SET_ORDER_MAX).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type UpdateWorkoutSessionInput = z.infer<typeof updateWorkoutSessionSchema>;

export const listWorkoutSessionsQuerySchema = z
  .object({
    workoutType: z.enum(WORKOUT_TYPES).optional(),
    fromLocalDate: localDateSchema.optional(),
    toLocalDate: localDateSchema.optional(),
    ...paginationFields,
  })
  .strict()
  .refine(
    (value) =>
      value.fromLocalDate === undefined ||
      value.toLocalDate === undefined ||
      value.fromLocalDate <= value.toLocalDate,
    { path: ["toLocalDate"], message: "结束日期不能早于开始日期" },
  );

export type ListWorkoutSessionsQuery = z.infer<typeof listWorkoutSessionsQuerySchema>;

/** `POST /api/fitness/sessions/{id}/duplicate`：复制到指定日期。 */
export const duplicateWorkoutSessionSchema = z
  .object({ occurredLocalDate: localDateSchema })
  .strict();

export type DuplicateWorkoutSessionInput = z.infer<typeof duplicateWorkoutSessionSchema>;

// ---------------------------------------------------------------------------
// 动作库
// ---------------------------------------------------------------------------

export const createExerciseSchema = z
  .object({
    name: z.string().trim().min(1, "动作名称不能为空").max(80),
    category: z.string().trim().min(1).max(50).optional(),
  })
  .strict();

export type CreateExerciseInput = z.infer<typeof createExerciseSchema>;

export const listExercisesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(80).optional(),
    ...paginationFields,
  })
  .strict();

export type ListExercisesQuery = z.infer<typeof listExercisesQuerySchema>;

// ---------------------------------------------------------------------------
// 身体指标
// ---------------------------------------------------------------------------

export const createBodyMetricSchema = z
  .object({
    metricType: z.enum(BODY_METRIC_TYPES),
    value: z.number().min(0, "数值不能为负"),
    unit: z.string().trim().min(1, "单位不能为空").max(10),
    measuredLocalDate: localDateSchema,
    method: z.string().trim().min(1).max(100).optional(),
    notes: z.string().max(500).optional(),
  })
  .strict();

export type CreateBodyMetricInput = z.infer<typeof createBodyMetricSchema>;

export const listBodyMetricsQuerySchema = z
  .object({
    metricType: z.enum(BODY_METRIC_TYPES).optional(),
    fromLocalDate: localDateSchema.optional(),
    toLocalDate: localDateSchema.optional(),
    ...paginationFields,
  })
  .strict()
  .refine(
    (value) =>
      value.fromLocalDate === undefined ||
      value.toLocalDate === undefined ||
      value.fromLocalDate <= value.toLocalDate,
    { path: ["toLocalDate"], message: "结束日期不能早于开始日期" },
  );

export type ListBodyMetricsQuery = z.infer<typeof listBodyMetricsQuerySchema>;

/** `GET /api/fitness/metrics/trend?metricType=WEIGHT`。 */
export const trendQuerySchema = z.object({ metricType: z.enum(BODY_METRIC_TYPES) }).strict();

export type TrendQuery = z.infer<typeof trendQuerySchema>;

// ---------------------------------------------------------------------------
// 路径参数
// ---------------------------------------------------------------------------

export const fitnessIdParamSchema = z.object({ id: idSchema }).strict();
