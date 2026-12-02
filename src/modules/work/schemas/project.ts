import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { PROJECT_STATUSES } from "@/modules/work/enums";
import { idSchema, isoDateTimeSchema } from "./common";

/**
 * Project 请求 schema（phase1-design.md §2.2 / §3.1）。
 *
 * 关键：`phase` 是**自定义字符串**而不是 `z.enum` 白名单（冲突 C2），
 * 默认阶段只作为 `<datalist>` 候选；`status` 才用枚举。
 */

const projectFields = {
  name: z.string().trim().min(1, "项目名称不能为空").max(120, "项目名称最多 120 字"),
  code: z.string().trim().min(1).max(40, "项目代号最多 40 字").optional(),
  clientName: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(4000, "项目描述最多 4000 字").optional(),
  phase: z.string().trim().min(1, "阶段不能为空").max(50, "阶段最多 50 字").optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  plannedStartAt: isoDateTimeSchema.optional(),
  plannedEndAt: isoDateTimeSchema.optional(),
};

export const createProjectSchema = z.object(projectFields).strict();

export const updateProjectSchema = z
  .object(projectFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

/** `?includeArchived=false` 是字符串，不能直接用 `z.coerce.boolean()`（"false" 会变 true）。 */
const includeArchivedSchema = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

export const listProjectsQuerySchema = z
  .object({
    status: z.enum(PROJECT_STATUSES).optional(),
    phase: z.string().trim().min(1).max(50).optional(),
    clientName: z.string().trim().min(1).max(120).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    includeArchived: includeArchivedSchema,
    ...paginationFields,
  })
  .strict();

export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export const projectIdParamSchema = z.object({ id: idSchema }).strict();
