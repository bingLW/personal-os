import { addLocalDays, diffLocalDays, isValidLocalDate, weekdayOf, type LocalDate } from "@/lib/dates";
import type { DiaryAnalysisType } from "@/modules/diary/enums";

/**
 * 分析区间校验（纯函数，可单测）。
 *
 * 口径：
 * - DAILY：起止同一天；
 * - WEEKLY：7 天，且首日等于 owner 的周首日；
 * - MONTHLY：自然月整月（1 号到月末）；
 * - CUSTOM / QUESTION：起止有序，最多 92 天；
 * - 任何类型都不允许区间终点晚于「今天」（本机时区下的今天由调用方传入）。
 */

export type AnalysisPeriod = {
  analysisType: DiaryAnalysisType;
  periodStart: string;
  periodEnd: string;
};

export type PeriodContext = {
  weekStartsOn: number;
  today: string;
};

const MAX_CUSTOM_DAYS = 92;

function lastDayOfMonth(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${date.slice(0, 4)}-${date.slice(5, 7)}-${String(lastDay).padStart(2, "0")}`;
}

/** @returns 错误文案；合法时返回 `null`。 */
export function validateAnalysisPeriod(
  period: AnalysisPeriod,
  context: PeriodContext,
): string | null {
  const { periodStart, periodEnd, analysisType } = period;
  if (!isValidLocalDate(periodStart) || !isValidLocalDate(periodEnd)) {
    return "日期格式必须是 YYYY-MM-DD";
  }
  if (periodStart > periodEnd) {
    return "开始日期不能晚于结束日期";
  }
  if (periodEnd > context.today) {
    return "结束日期不能晚于今天";
  }

  const days = diffLocalDays(periodEnd, periodStart) + 1;

  switch (analysisType) {
    case "DAILY":
      return periodStart === periodEnd ? null : "日分析的起止日期必须是同一天";
    case "WEEKLY": {
      if (days !== 7) {
        return "周分析必须覆盖完整 7 天";
      }
      const expected = ((context.weekStartsOn % 7) + 7) % 7;
      return weekdayOf(periodStart) === expected ? null : "周分析的开始日期不是所选周首日";
    }
    case "MONTHLY": {
      if (!periodStart.endsWith("-01")) {
        return "月分析必须从当月 1 号开始";
      }
      return periodEnd === lastDayOfMonth(periodStart) ? null : "月分析必须覆盖完整自然月";
    }
    case "CUSTOM":
    case "QUESTION": {
      if (days > MAX_CUSTOM_DAYS) {
        return `自定义区间最多 ${MAX_CUSTOM_DAYS} 天，请缩短区间`;
      }
      return null;
    }
    default:
      return "未知分析类型";
  }
}

/** 便捷函数：按周首日取某日期所在周。 */
export function weekRangeOf(date: string, weekStartsOn: number): { start: string; end: string } {
  const expected = ((weekStartsOn % 7) + 7) % 7;
  const offset = (weekdayOf(date) - expected + 7) % 7;
  const start = addLocalDays(date as LocalDate, -offset);
  return { start, end: addLocalDays(start, 6) };
}
