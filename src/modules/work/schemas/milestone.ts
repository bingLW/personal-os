import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { MILESTONE_STATUSES } from "@/modules/work/enums";
import { idSchema, isoDateTimeSchema } from "./common";

/**
 * Milestone 请求 schema（phase1-design.md §3.3）。
 *
 * `plannedAt` / `forecastAt` / `completedAt` 是三个独立字段。
 * update 只接受 plannedAt / forecastAt —— `completedAt` 与 `status`
 * 只能通过 `/complete` 写入，避免绕过 `ACHIEVED` 语义。
 */

const milestoneFields = {
  projectId: z.string().min(1),
  name: z.string().trim().min(1, "里程碑名称不能为空").max(200),
  description: z.string().max(4000).optional(),
  plannedAt: isoDateTimeSchema.optional(),
  forecastAt: isoDateTimeSchema.optional(),
  completedAt: isoDateTimeSchema.optional(),
  status: z.enum(MILESTONE_STATUSES).optional(),
  acceptanceCriteria: z.string().max(2000).optional(),
};

export const createMilestoneSchema = z.object(milestoneFields).strict();

export const updateMilestoneSchema = z
  .object(milestoneFields)
  .omit({ projectId: true, completedAt: true, status: true })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;

export const completeMilestoneSchema = z
  .object({ completedAt: isoDateTimeSchema.optional() })
  .strict();

export const listMilestonesQuerySchema = z
  .object({
    projectId: z.string().min(1).optional(),
    status: z.enum(MILESTONE_STATUSES).optional(),
    ...paginationFields,
  })
  .strict();

export type ListMilestonesQuery = z.infer<typeof listMilestonesQuerySchema>;

export const milestoneIdParamSchema = z.object({ id: idSchema }).strict();
