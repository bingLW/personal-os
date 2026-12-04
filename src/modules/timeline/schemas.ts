import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";

/**
 * 时间线查询 schema（phase2-design.md §3.3 / T29）。
 *
 * 三条与"天"有关的约定：
 * - 区间两端都是 **owner 时区下的 `YYYY-MM-DD`**，服务层用 `localDayRange` 换成 UTC 半开区间；
 * - 分页单位是"天"而不是"条"：`page` 是第几页天，`pageSize` 是每页天数；
 * - `pageSize` 上限单独收紧到 31（`paginationFields` 的 100 对时间线没有意义，
 *   一次拉 100 天的六类流水只会让首屏变慢）。
 */

export const TIMELINE_TYPES = [
  "TASK",
  "MILESTONE",
  "WORK_LOG",
  "WORKOUT",
  "STUDY",
  "CAPTURE",
] as const;
export type TimelineType = (typeof TIMELINE_TYPES)[number];

export const TIMELINE_TYPE_LABELS: Record<TimelineType, string> = {
  TASK: "任务",
  MILESTONE: "里程碑",
  WORK_LOG: "工作日志",
  WORKOUT: "训练",
  STUDY: "学习",
  CAPTURE: "快速记录",
};

/** 默认每页天数（两周）。 */
export const TIMELINE_DEFAULT_PAGE_SIZE = 14;
/** 每页天数上限：再大就没有"分页"的意义了。 */
export const TIMELINE_MAX_PAGE_SIZE = 31;
/** 单次请求最多覆盖的天数（含首尾），防止一次把半年流水全捞出来。 */
export const TIMELINE_MAX_RANGE_DAYS = 92;

/**
 * `?types=TASK,WORKOUT` → `["TASK", "WORKOUT"]`。
 *
 * - 去空白、去空段、去重（顺序保留第一次出现的顺序）；
 * - 任何非法值（含大小写不符）都 400，不做"猜测纠正"；
 * - `?types=` 视作空集合 → 400（要看全部就不要传这个参数）。
 */
export const timelineTypesParamSchema = z
  .string()
  .transform((raw) =>
    Array.from(new Set(raw.split(",").map((value) => value.trim()).filter((value) => value !== ""))),
  )
  .pipe(z.array(z.enum(TIMELINE_TYPES)).min(1, "至少选择一种时间线类型"));

export const listTimelineQuerySchema = z
  .object({
    fromLocalDate: localDateSchema.optional(),
    toLocalDate: localDateSchema.optional(),
    types: timelineTypesParamSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(TIMELINE_MAX_PAGE_SIZE, `每页天数最多 ${TIMELINE_MAX_PAGE_SIZE} 天`)
      .default(TIMELINE_DEFAULT_PAGE_SIZE),
  })
  .strict()
  .refine(
    (value) =>
      value.fromLocalDate === undefined ||
      value.toLocalDate === undefined ||
      value.fromLocalDate <= value.toLocalDate,
    { path: ["toLocalDate"], message: "结束日期不能早于开始日期" },
  );

export type ListTimelineQuery = z.infer<typeof listTimelineQuerySchema>;
