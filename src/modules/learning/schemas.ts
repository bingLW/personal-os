import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { idSchema, localDateSchema } from "@/modules/work/schemas/common";

/**
 * 学习领域枚举与请求 schema（phase2-design.md §2.1 / §3.2 / T27）。
 *
 * - `status` **只在** `changeLearningGoalStatusSchema` 里出现，`create` / `update`
 *   都不接受它：唯一状态变更入口是 `POST /api/learning/goals/{id}/status`，
 *   避免绕过状态机与审计（与 Task 的结论一致）。
 * - 日期只收 `YYYY-MM-DD`（owner 时区），服务端用 `endOfLocalDayUtc` 转 UTC 时刻。
 * - 所有对象 `.strict()`：未知字段直接 400。
 */

// ---------------------------------------------------------------------------
// 枚举与标签
// ---------------------------------------------------------------------------

export const LEARNING_GOAL_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "PAUSED",
  "DONE",
  "ARCHIVED",
] as const;
export type LearningGoalStatus = (typeof LEARNING_GOAL_STATUSES)[number];

export const LEARNING_GOAL_STATUS_LABELS: Record<LearningGoalStatus, string> = {
  NOT_STARTED: "未开始",
  IN_PROGRESS: "进行中",
  PAUSED: "已暂停",
  DONE: "已完成",
  ARCHIVED: "已归档",
};

// ---------------------------------------------------------------------------
// 学习目标
// ---------------------------------------------------------------------------

const goalFields = {
  title: z.string().trim().min(1, "目标标题不能为空").max(200, "目标标题最多 200 字"),
  subject: z.string().trim().min(1, "学科 / 主题不能为空").max(100, "学科 / 主题最多 100 字"),
  description: z.string().max(4000).optional(),
  /** 用户时区下的日期；服务端按当地 23:59:59.999 转 UTC 时刻。 */
  startLocalDate: localDateSchema.optional(),
  targetLocalDate: localDateSchema.optional(),
};

export const createLearningGoalSchema = z.object(goalFields).strict();
export type CreateLearningGoalInput = z.infer<typeof createLearningGoalSchema>;

/** 更新目标：不接受 `status`（`.strict()` 会拒绝），状态只能走 `/status`。 */
export const updateLearningGoalSchema = z
  .object(goalFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");
export type UpdateLearningGoalInput = z.infer<typeof updateLearningGoalSchema>;

export const changeLearningGoalStatusSchema = z
  .object({ status: z.enum(LEARNING_GOAL_STATUSES) })
  .strict();
export type ChangeLearningGoalStatusInput = z.infer<typeof changeLearningGoalStatusSchema>;

export const listLearningGoalsQuerySchema = z
  .object({
    status: z.enum(LEARNING_GOAL_STATUSES).optional(),
    subject: z.string().trim().min(1).max(100).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    ...paginationFields,
  })
  .strict();
export type ListLearningGoalsQuery = z.infer<typeof listLearningGoalsQuerySchema>;

// ---------------------------------------------------------------------------
// 学习记录
// ---------------------------------------------------------------------------

const studySessionFields = {
  goalId: z.string().min(1).optional(),
  occurredLocalDate: localDateSchema,
  durationMinutes: z
    .number()
    .int()
    .min(1, "学习时长至少 1 分钟")
    .max(1440, "学习时长最多 1440 分钟"),
  content: z.string().trim().min(1, "学习内容不能为空").max(2000, "学习内容最多 2000 字"),
  resource: z.string().trim().max(500).optional(),
  completionNote: z.string().max(1000).optional(),
};

export const createStudySessionSchema = z.object(studySessionFields).strict();
export type CreateStudySessionInput = z.infer<typeof createStudySessionSchema>;

/** 更新学习记录：`goalId` 可传 null 以解除归属（`goals.id` 是 SetNull 关系）。 */
export const updateStudySessionSchema = z
  .object({
    goalId: z.string().min(1).nullable().optional(),
    occurredLocalDate: localDateSchema.optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    content: z.string().trim().min(1).max(2000).optional(),
    resource: z.string().trim().max(500).optional(),
    completionNote: z.string().max(1000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");
export type UpdateStudySessionInput = z.infer<typeof updateStudySessionSchema>;

export const listStudySessionsQuerySchema = z
  .object({
    goalId: z.string().min(1).optional(),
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
export type ListStudySessionsQuery = z.infer<typeof listStudySessionsQuerySchema>;

// ---------------------------------------------------------------------------
// 路径参数
// ---------------------------------------------------------------------------

export const learningGoalIdParamSchema = z.object({ id: idSchema }).strict();
export const studySessionIdParamSchema = z.object({ id: idSchema }).strict();
