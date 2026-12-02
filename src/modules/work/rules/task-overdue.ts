/**
 * 逾期判定（phase1-design.md §4.2）。
 *
 * 唯一标准：`dueAt < now`（UTC 时刻严格比较）+ 状态非终态。
 * owner 时区**只**用于两处：① 日期输入转 UTC 时刻；②「今天到期」的区间判定。
 * 绝不用服务器本地时区，也不用 `Date.getHours()` / `toISOString().slice(0,10)`。
 */
import {
  addLocalDays,
  isValidLocalDate,
  localDayRange,
  localTimeToUtc,
  localWeekRange,
  toLocalDate,
  type WeekStartsOn,
} from "@/lib/dates";
import type { TaskStatus } from "@/modules/work/enums";

export type TaskDueState = "OVERDUE" | "DUE_TODAY" | "UPCOMING" | "NO_DUE_DATE" | "CLOSED";

export type TaskDueInput = {
  status: TaskStatus;
  dueAt: Date | null;
};

/** 日期输入框的 `YYYY-MM-DD` → 当日 23:59:59.999（用户时区）对应的 UTC 时刻。 */
export function endOfLocalDayUtc(localDate: string, timeZone: string): Date {
  if (!isValidLocalDate(localDate)) {
    throw new RangeError(`无效的本地日期：${localDate}`);
  }
  const nextMidnight = localTimeToUtc(addLocalDays(localDate, 1), 0, timeZone);
  return new Date(nextMidnight.getTime() - 1);
}

export function taskDueState(input: TaskDueInput, now: Date, timeZone: string): TaskDueState {
  if (input.status === "DONE" || input.status === "CANCELLED") {
    return "CLOSED";
  }
  if (input.dueAt === null) {
    return "NO_DUE_DATE";
  }
  if (input.dueAt.getTime() < now.getTime()) {
    return "OVERDUE";
  }

  // 未逾期时再判断是否为 owner 时区下的「今天」
  const { startUtc, endUtcExclusive } = localDayRange(toLocalDate(now, timeZone), timeZone);
  if (
    input.dueAt.getTime() >= startUtc.getTime() &&
    input.dueAt.getTime() < endUtcExclusive.getTime()
  ) {
    return "DUE_TODAY";
  }
  return "UPCOMING";
}

/** 纯 UTC 时刻比较，无需时区参数。 */
export function isTaskOverdue(input: TaskDueInput, now: Date): boolean {
  return (
    input.status !== "DONE" &&
    input.status !== "CANCELLED" &&
    input.dueAt !== null &&
    input.dueAt.getTime() < now.getTime()
  );
}

function normalizeWeekStartsOn(value: number): WeekStartsOn {
  return Number.isInteger(value) && value >= 0 && value <= 6
    ? (value as WeekStartsOn)
    : 1;
}

/**
 * `view=today` / `view=week` 的 UTC 半开区间。
 *
 * `null` 表示不按视图筛选（`all`）。区间由 `src/lib/dates` 计算，
 * DST 日得到 23h / 25h，跨午夜不会多算或少算。
 */
export function taskViewRange(
  view: "today" | "week" | "all",
  now: Date,
  timeZone: string,
  weekStartsOn: number = 1,
): { startUtc: Date; endUtcExclusive: Date } | null {
  const today = toLocalDate(now, timeZone);
  if (view === "today") {
    return localDayRange(today, timeZone);
  }
  if (view === "week") {
    return localWeekRange(today, timeZone, normalizeWeekStartsOn(weekStartsOn));
  }
  return null;
}
