import {
  addLocalDays,
  DEFAULT_WEEK_STARTS_ON,
  weekdayOf,
  type LocalDate,
  type WeekStartsOn,
} from "@/lib/dates";

/**
 * 周键（week key）纯函数（phase2-design.md §3.4 / §9 风险「周界计算」）。
 *
 * 为什么单独一个文件：
 * - 周复盘的**主键**是 `weekStartLocalDate`，它必须等于"按用户 `weekStartsOn` 算出的那一周首日"。
 *   写死周一（或写死周日）会让 `weekStartsOn=0` 的用户在跨周时把两周的数据记到同一行；
 * - 跨月 / 跨年是同一类错误的高发点（`2026-12-28` 那一周跨到 `2027-01-03`），
 *   所以所有算术都走 `@/lib/dates` 的 `addLocalDays`（UTC 零点算术，不受 DST 影响），
 *   不碰 `getMonth()` / `getDate()` 这类本机时区 API。
 *
 * 与 `@/lib/dates` 的 `localWeekRange()` 的关系：
 * - `localWeekRange(date, timeZone, weekStartsOn)` 直接给出**含该日的那一周**的本地日期与 UTC 区间；
 * - 这里给出的是**纯本地日期**版本（不需要 timeZone），供 schema 校验与服务层算周键；
 * - 两者必须一致，`tests/integration/review-service.test.ts` 有一条断言直接比对二者。
 */

/**
 * 周起始日类型在本模块 re-export：
 * 调用方（服务层、周复盘页的导航组件）都只关心"周"的语义，不该为了一个类型
 * 再去 `@/lib/dates` 引一次——那是两处口径可能漂移的入口。
 */
export type { WeekStartsOn };

/** 一周的天数。 */
export const WEEK_LENGTH_DAYS = 7;

/** 周起始日的中文名（用于 400 文案，让用户知道"按你的设置应该从哪天开始"）。 */
export const WEEKDAY_LABELS: Record<WeekStartsOn, string> = {
  0: "周日",
  1: "周一",
  2: "周二",
  3: "周三",
  4: "周四",
  5: "周五",
  6: "周六",
};

/**
 * 把任意数字收敛成合法的 `WeekStartsOn`。
 *
 * `OwnerAccount.weekStartsOn` 在 schema 里是 `Int`，理论上可以是 7 / -1；
 * 这种脏数据不该让复盘直接 500，退回到项目默认（周一）并继续。
 */
export function normalizeWeekStartsOn(value: number | null | undefined): WeekStartsOn {
  switch (value) {
    case 0:
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
      return value;
    default:
      return DEFAULT_WEEK_STARTS_ON;
  }
}

/**
 * 含 `localDate` 的那一周的首日。
 *
 * 例（`weekStartsOn = 1`）：`2026-12-03`（周四）→ `2026-11-30`（周一）；
 * 例（`weekStartsOn = 0`）：`2026-12-03`（周四）→ `2026-11-29`（周日）。
 */
export function weekStartLocalDate(
  localDate: LocalDate,
  weekStartsOn: WeekStartsOn = DEFAULT_WEEK_STARTS_ON,
): LocalDate {
  const weekday = weekdayOf(localDate);
  // +7 是为了让负数取模回到 0..6：weekday < weekStartsOn 时要往前退到上一周
  const offset = (weekday - weekStartsOn + 7) % 7;
  return addLocalDays(localDate, -offset);
}

/** 某周的最后一天（首日 + 6 天）。 */
export function weekEndLocalDate(weekStart: LocalDate): LocalDate {
  return addLocalDays(weekStart, WEEK_LENGTH_DAYS - 1);
}

/**
 * `localDate` 是否正好是某周的首日。
 *
 * 周复盘的 `weekStartLocalDate` 必须过这一关：否则 `PUT` 一个周三的日期会静默
 * 生成一行"周三开始的周"，与页面按周首日查询的口径错开，数据就再也找不回来了。
 */
export function isWeekStart(
  localDate: LocalDate,
  weekStartsOn: WeekStartsOn = DEFAULT_WEEK_STARTS_ON,
): boolean {
  return weekStartLocalDate(localDate, weekStartsOn) === localDate;
}

/** 周首日平移 `weeks` 周（负数为往前）。供 T32 的「上一周 / 下一周」使用。 */
export function shiftWeekStart(weekStart: LocalDate, weeks: number): LocalDate {
  return addLocalDays(weekStart, weeks * WEEK_LENGTH_DAYS);
}
