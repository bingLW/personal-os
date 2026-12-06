import {
  addLocalDays,
  diffLocalDays,
  localDayRange,
  type LocalDate,
} from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import {
  MAX_ANALYTICS_RANGE_DAYS,
  type AnalyticsQuery,
  type AnalyticsRangeKey,
} from "../schemas";

/**
 * 分析区间解析（A02）。
 *
 * 只走 `@/lib/dates`：预设区间以 owner 时区的今天为终点；
 * UTC 边界用 `localDayRange` 生成半开区间 `[起始日 00:00, 结束日次日 00:00)`。
 */
export type ResolvedAnalyticsRange = {
  key: AnalyticsRangeKey;
  fromLocalDate: LocalDate;
  toLocalDate: LocalDate;
  /** 含首尾的日历天数。 */
  days: number;
  startUtc: Date;
  endUtcExclusive: Date;
};

export function resolveAnalyticsRange(
  query: AnalyticsQuery,
  todayLocalDate: LocalDate,
  timeZone: string,
): ResolvedAnalyticsRange {
  const fromLocalDate =
    query.range === "custom"
      ? (query.fromLocalDate as LocalDate)
      : addLocalDays(todayLocalDate, -(Number(query.range) - 1));
  const toLocalDate =
    query.range === "custom" ? (query.toLocalDate as LocalDate) : todayLocalDate;

  const days = diffLocalDays(toLocalDate, fromLocalDate) + 1;
  if (days < 1) {
    throw AppError.validation("结束日期不能早于开始日期");
  }
  if (days > MAX_ANALYTICS_RANGE_DAYS) {
    throw AppError.validation(`统计区间最多 ${MAX_ANALYTICS_RANGE_DAYS} 天`);
  }

  const startUtc = localDayRange(fromLocalDate, timeZone).startUtc;
  const endUtcExclusive = localDayRange(toLocalDate, timeZone).endUtcExclusive;

  return { key: query.range, fromLocalDate, toLocalDate, days, startUtc, endUtcExclusive };
}

export function analyticsRangeSummary(range: ResolvedAnalyticsRange): string {
  return `${range.fromLocalDate} 至 ${range.toLocalDate}（含首尾，共 ${range.days} 天）`;
}
