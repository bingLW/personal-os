import {
  addLocalDays,
  localTimeToUtc,
  weekdayOf,
  type LocalDate,
} from "./local-date";

/** UTC 半开区间 `[startUtc, endUtcExclusive)`。 */
export type UtcRange = { startUtc: Date; endUtcExclusive: Date };

/** 本地日期闭区间 `[startLocalDate, endLocalDate]`。 */
export type LocalRange = { startLocalDate: LocalDate; endLocalDate: LocalDate };

/** 周起始日：0 = 周日 … 6 = 周六。默认 1（周一）。 */
export type WeekStartsOn = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DEFAULT_WEEK_STARTS_ON: WeekStartsOn = 1;

/**
 * 某一天的 UTC 区间。
 *
 * `endUtcExclusive` 是**次日零点**（半开区间），不要写成 23:59:59.999——
 * 后者在 DST 日会漏掉或多算最后一小时。
 */
export function localDayRange(date: LocalDate, timeZone: string): UtcRange {
  return {
    startUtc: localTimeToUtc(date, 0, timeZone),
    endUtcExclusive: localTimeToUtc(addLocalDays(date, 1), 0, timeZone),
  };
}

/** 含 `date` 的那一周（按 `weekStartsOn` 决定周首日）。 */
export function localWeekRange(
  date: LocalDate,
  timeZone: string,
  weekStartsOn: WeekStartsOn = DEFAULT_WEEK_STARTS_ON,
): LocalRange & UtcRange {
  const weekday = weekdayOf(date);
  const offset = (weekday - weekStartsOn + 7) % 7;

  const startLocalDate = addLocalDays(date, -offset);
  const endLocalDate = addLocalDays(startLocalDate, 6);

  return {
    startLocalDate,
    endLocalDate,
    startUtc: localTimeToUtc(startLocalDate, 0, timeZone),
    endUtcExclusive: localTimeToUtc(addLocalDays(endLocalDate, 1), 0, timeZone),
  };
}

/** 含 `date` 的那个自然月。 */
export function localMonthRange(date: LocalDate, timeZone: string): LocalRange & UtcRange {
  const yearText = date.slice(0, 4);
  const monthText = date.slice(5, 7);

  const startLocalDate = `${yearText}-${monthText}-01`;
  // Date.UTC(year, month, 0) = 上个月最后一天，正好是本月最后一天
  const lastDay = new Date(Date.UTC(Number(yearText), Number(monthText), 0)).getUTCDate();
  const endLocalDate = `${yearText}-${monthText}-${String(lastDay).padStart(2, "0")}`;

  return {
    startLocalDate,
    endLocalDate,
    startUtc: localTimeToUtc(startLocalDate, 0, timeZone),
    endUtcExclusive: localTimeToUtc(addLocalDays(endLocalDate, 1), 0, timeZone),
  };
}
