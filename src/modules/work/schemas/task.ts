import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/modules/work/enums";
import { idSchema, isoDateTimeSchema, localDateSchema } from "./common";

/**
 * Task 请求 schema（phase1-design.md §2.2 / §3.2）。
 *
 * `status` **不在 update schema 里**：唯一状态变更入口是
 * `POST /api/tasks/{id}/status`，避免绕过状态机与审计。
 */

const taskFields = {
  title: z.string().trim().min(1, "任务标题不能为空").max(200, "任务标题最多 200 字"),
  projectId: z.string().min(1).optional(),
  parentTaskId: z.string().min(1).optional(),
  description: z.string().max(4000).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeLabel: z.string().trim().min(1).max(80).optional(),
  plannedStartAt: isoDateTimeSchema.optional(),
  dueAt: isoDateTimeSchema.optional(),
  /** 用户时区下的日期；服务端按当地 23:59:59.999 转 UTC 时刻。 */
  dueLocalDate: localDateSchema.optional(),
  estimateMinutes: z.number().int().min(0).max(100_000).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  sourceCaptureId: z.string().min(1).optional(),
};

const dueExclusive = (value: { dueAt?: unknown; dueLocalDate?: unknown }): boolean =>
  !(value.dueAt !== undefined && value.dueLocalDate !== undefined);

export const createTaskSchema = z
  .object(taskFields)
  .strict()
  .refine(dueExclusive, "dueAt 与 dueLocalDate 不能同时提供");

export const updateTaskSchema = z
  .object(taskFields)
  // status 只能通过 /status 端点迁移，必须从 PATCH 里彻底移除（不是忽略）
  .omit({ status: true })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段")
  .refine(dueExclusive, "dueAt 与 dueLocalDate 不能同时提供");

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const transitionStatusSchema = z
  .object({
    status: z.enum(TASK_STATUSES),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

export type TransitionStatusInput = z.infer<typeof transitionStatusSchema>;

const includeArchivedSchema = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

export const listTasksQuerySchema = z
  .object({
    projectId: z.string().min(1).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    view: z.enum(["today", "week", "all"]).default("all"),
    q: z.string().trim().min(1).max(200).optional(),
    includeArchived: includeArchivedSchema,
    ...paginationFields,
  })
  .strict();

export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const taskIdParamSchema = z.object({ id: idSchema }).strict();
