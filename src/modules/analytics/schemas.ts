import { z } from "zod";
import { diffLocalDays } from "@/lib/dates";
import { localDateRangeIsOrdered, localDateSchema } from "@/lib/schemas/common";

/**
 * 分析中心查询 schema（Phase 2.1 / A02）。
 *
 * 三条约定：
 * - 预设区间 `7 / 30 / 90` 以 owner 时区的"今天"为终点、含首尾；
 * - `custom` 必须同时给起止日期，且最多 365 天（含首尾）；
 * - `domain` 只影响页面展示哪些分区，不改变统计口径。
 */

export const ANALYTICS_PRESET_DAYS = [7, 30, 90] as const;
export type AnalyticsPresetDays = (typeof ANALYTICS_PRESET_DAYS)[number];

export const ANALYTICS_RANGE_KEYS = ["7", "30", "90", "custom"] as const;
export type AnalyticsRangeKey = (typeof ANALYTICS_RANGE_KEYS)[number];

export const DEFAULT_ANALYTICS_RANGE: AnalyticsRangeKey = "30";
export const MAX_ANALYTICS_RANGE_DAYS = 365;

export const ANALYTICS_RANGE_LABELS: Record<AnalyticsRangeKey, string> = {
  "7": "近 7 天",
  "30": "近 30 天",
  "90": "近 90 天",
  custom: "自定义区间",
};

export const ANALYTICS_DOMAINS = ["all", "work", "fitness", "learning"] as const;
export type AnalyticsDomain = (typeof ANALYTICS_DOMAINS)[number];

export const ANALYTICS_DOMAIN_LABELS: Record<AnalyticsDomain, string> = {
  all: "全部",
  work: "工作",
  fitness: "健身",
  learning: "学习",
};

export const analyticsQuerySchema = z
  .object({
    range: z.enum(ANALYTICS_RANGE_KEYS).default(DEFAULT_ANALYTICS_RANGE),
    fromLocalDate: localDateSchema.optional(),
    toLocalDate: localDateSchema.optional(),
    domain: z.enum(ANALYTICS_DOMAINS).default("all"),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.range !== "custom") {
      // 切换回预设区间时，URL 上残留的日期一律忽略，不参与校验。
      return;
    }

    if (value.fromLocalDate === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["fromLocalDate"],
        message: "自定义区间必须填写开始日期",
      });
    }
    if (value.toLocalDate === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["toLocalDate"],
        message: "自定义区间必须填写结束日期",
      });
    }
    if (!localDateRangeIsOrdered(value)) {
      ctx.addIssue({
        code: "custom",
        path: ["toLocalDate"],
        message: "结束日期不能早于开始日期",
      });
      return;
    }
    if (
      value.fromLocalDate !== undefined &&
      value.toLocalDate !== undefined &&
      diffLocalDays(value.toLocalDate, value.fromLocalDate) + 1 > MAX_ANALYTICS_RANGE_DAYS
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["toLocalDate"],
        message: `统计区间最多 ${MAX_ANALYTICS_RANGE_DAYS} 天`,
      });
    }
  });

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
