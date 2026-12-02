import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { WORK_LOG_CATEGORIES } from "@/modules/work/enums";
import { idSchema, isoDateTimeSchema, localDateSchema } from "./common";

/**
 * WorkLog 请求 schema（phase1-design.md §3.5 / §5）。
 *
 * 没有 DELETE 端点（C4：schema 无 archivedAt，Phase 1 不提供删除）。
 * `sourceCaptureId` 不出现在 update 中——它指向的 QuickCapture.rawText 是原文，只读。
 */
const workLogFields = {
  content: z.string().trim().min(1, "日志内容不能为空").max(5000),
  occurredAt: isoDateTimeSchema.optional(),
  projectId: z.string().min(1).optional(),
  category: z.enum(WORK_LOG_CATEGORIES).optional(),
  outcome: z.string().max(2000).optional(),
  blocker: z.string().max(2000).optional(),
  nextAction: z.string().max(2000).optional(),
  durationMinutes: z.number().int().min(0).max(100_000).optional(),
};

export const createWorkLogSchema = z.object(workLogFields).strict();

export const updateWorkLogSchema = z
  .object(workLogFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type CreateWorkLogInput = z.infer<typeof createWorkLogSchema>;
export type UpdateWorkLogInput = z.infer<typeof updateWorkLogSchema>;

export const listWorkLogsQuerySchema = z
  .object({
    projectId: z.string().min(1).optional(),
    fromLocalDate: localDateSchema.optional(),
    toLocalDate: localDateSchema.optional(),
    category: z.enum(WORK_LOG_CATEGORIES).optional(),
    q: z.string().trim().min(1).max(200).optional(),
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

export type ListWorkLogsQuery = z.infer<typeof listWorkLogsQuerySchema>;

export const workLogIdParamSchema = z.object({ id: idSchema }).strict();
