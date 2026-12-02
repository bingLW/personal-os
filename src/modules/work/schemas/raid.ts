import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import {
  LIKELIHOODS,
  RAID_STATUSES,
  RAID_TYPES,
  SEVERITIES,
} from "@/modules/work/enums";
import { idSchema, isoDateTimeSchema } from "./common";

/** RAID 请求 schema（phase1-design.md §2.2 / §3.4）。 */
const raidFields = {
  type: z.enum(RAID_TYPES),
  title: z.string().trim().min(1, "标题不能为空").max(200),
  projectId: z.string().min(1).optional(),
  description: z.string().max(4000).optional(),
  severity: z.enum(SEVERITIES).optional(),
  /** 只有 RISK 允许 likelihood。 */
  likelihood: z.enum(LIKELIHOODS).optional(),
  /** 只有 RISK 允许人工覆盖评分（1–12）。 */
  riskScoreOverride: z.number().int().min(1).max(12).optional(),
  ownerLabel: z.string().trim().min(1).max(80).optional(),
  identifiedAt: isoDateTimeSchema.optional(),
  targetResolutionAt: isoDateTimeSchema.optional(),
  mitigation: z.string().max(4000).optional(),
  relatedTaskId: z.string().min(1).optional(),
  relatedMilestoneId: z.string().min(1).optional(),
};

/** 非 RISK 传 likelihood 或 override 一律 400（C1 / §4.4）。 */
function rejectNonRiskScoring(
  value: { type: string; likelihood?: unknown; riskScoreOverride?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (value.type === "RISK") {
    return;
  }
  if (value.likelihood !== undefined) {
    ctx.addIssue({ code: "custom", path: ["likelihood"], message: "只有 RISK 允许 likelihood" });
  }
  if (value.riskScoreOverride !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["riskScoreOverride"],
      message: "只有 RISK 允许人工调整评分",
    });
  }
}

export const createRaidSchema = z
  .object(raidFields)
  .strict()
  .superRefine(rejectNonRiskScoring);

/** 更新时不接受 type；非 RISK 的评分字段由 service 结合当前记录类型拒绝。 */
export const updateRaidSchema = z
  .object(raidFields)
  .omit({ type: true, relatedTaskId: true, relatedMilestoneId: true })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type CreateRaidInput = z.infer<typeof createRaidSchema>;
export type UpdateRaidInput = z.infer<typeof updateRaidSchema>;

export const closeRaidSchema = z
  .object({ closureNote: z.string().trim().min(1, "关闭说明不能为空").max(2000) })
  .strict();

export const listRaidQuerySchema = z
  .object({
    projectId: z.string().min(1).optional(),
    type: z.enum(RAID_TYPES).optional(),
    status: z.enum(RAID_STATUSES).optional(),
    severity: z.enum(SEVERITIES).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    ...paginationFields,
  })
  .strict();

export type ListRaidQuery = z.infer<typeof listRaidQuerySchema>;

export const raidIdParamSchema = z.object({ id: idSchema }).strict();
