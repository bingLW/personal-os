import { addLocalDays, toLocalDate, type LocalDate, type WeekStartsOn } from "@/lib/dates";
import { weekStartLocalDate } from "@/modules/review/rules/week";

/**
 * 按周分桶（A02）。
 *
 * 分桶键与复盘周键同源（`weekStartLocalDate`），保证分析中心与周复盘对"哪一周"
 * 的理解一致。桶本身按请求区间裁剪：首尾桶可能不足 7 天，但事件仍属于原周，
 * 只是统计范围不越出用户选择的日期。
 */
export type WeekBucket = {
  weekStartLocalDate: LocalDate;
  startLocalDate: LocalDate;
  endLocalDate: LocalDate;
};

export function buildWeekBuckets(
  fromLocalDate: LocalDate,
  toLocalDate: LocalDate,
  weekStartsOn: WeekStartsOn,
): WeekBucket[] {
  const buckets: WeekBucket[] = [];
  let cursor = weekStartLocalDate(fromLocalDate, weekStartsOn);

  while (cursor <= toLocalDate) {
    const weekEnd = addLocalDays(cursor, 6);
    buckets.push({
      weekStartLocalDate: cursor,
      startLocalDate: cursor < fromLocalDate ? fromLocalDate : cursor,
      endLocalDate: weekEnd > toLocalDate ? toLocalDate : weekEnd,
    });
    cursor = addLocalDays(cursor, 7);
  }

  return buckets;
}

/** 某时刻落在哪个周桶（返回该周首日）。 */
export function weekKeyOf(
  instant: Date,
  timeZone: string,
  weekStartsOn: WeekStartsOn,
): LocalDate {
  return weekStartLocalDate(toLocalDate(instant, timeZone), weekStartsOn);
}

export function countByWeek(
  instants: readonly Date[],
  buckets: readonly WeekBucket[],
  timeZone: string,
  weekStartsOn: WeekStartsOn,
): Map<LocalDate, number> {
  const counts = new Map<LocalDate, number>(buckets.map((bucket) => [bucket.weekStartLocalDate, 0]));
  for (const instant of instants) {
    const key = weekKeyOf(instant, timeZone, weekStartsOn);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function sumMinutesByWeek(
  rows: readonly { occurredAt: Date; durationMinutes: number | null }[],
  buckets: readonly WeekBucket[],
  timeZone: string,
  weekStartsOn: WeekStartsOn,
): Map<LocalDate, number> {
  const sums = new Map<LocalDate, number>(buckets.map((bucket) => [bucket.weekStartLocalDate, 0]));
  for (const row of rows) {
    const key = weekKeyOf(row.occurredAt, timeZone, weekStartsOn);
    sums.set(key, (sums.get(key) ?? 0) + (row.durationMinutes ?? 0));
  }
  return sums;
}
