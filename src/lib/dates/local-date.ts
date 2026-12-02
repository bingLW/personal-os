/**
 * localDate 与 UTC 互转。
 *
 * 三条铁律（phase0-design.md §6.1）：
 * 1. `DateTime` 一律存 UTC；
 * 2. "某一天"是 `YYYY-MM-DD` **字符串**，不是 Date 对象；
 * 3. 时区边界只能由本模块计算，禁止 `getHours()` / `toISOString().slice(0,10)`。
 */

/** 严格 `YYYY-MM-DD`。 */
export type LocalDate = string;

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;

/** 校验 `YYYY-MM-DD`，并拒绝 2026-02-30 这类不存在的日期。 */
export function isValidLocalDate(value: string): value is LocalDate {
  if (!LOCAL_DATE_PATTERN.test(value)) {
    return false;
  }
  const [yearText = "", monthText = "", dayText = ""] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
  );
}

/**
 * 时区是否合法。
 *
 * 用 `Intl` 实际试探，不维护白名单（白名单会随 tzdata 更新而过期）。
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (typeof timeZone !== "string" || timeZone.trim() === "") {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function nowUtc(): Date {
  return new Date();
}

/** `YYYY-MM-DD` → 该日 UTC 零点的毫秒数（仅用于日期算术，不代表业务时刻）。 */
export function localDateToUtcMidnight(date: LocalDate): number {
  const [yearText = "1970", monthText = "1", dayText = "1"] = date.split("-");
  return Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText));
}

/** 毫秒数 → `YYYY-MM-DD`（按 UTC 取年月日，避免本机时区干扰）。 */
function utcMidnightToLocalDate(ms: number): LocalDate {
  const date = new Date(ms);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 某一时刻在指定时区下的"日期"。
 *
 * 例：`2026-12-01T16:30:00Z` 在 `Asia/Shanghai` 是 `2026-12-02`，在 `UTC` 是 `2026-12-01`。
 */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/**
 * 日期加减天数。
 *
 * 在 UTC 零点上做算术，因此**不受 DST 影响**：`addLocalDays("2026-03-29", 1)` 永远是
 * `2026-03-30`，不会因为那天只有 23 小时而偏移。
 */
export function addLocalDays(date: LocalDate, days: number): LocalDate {
  return utcMidnightToLocalDate(localDateToUtcMidnight(date) + days * MS_PER_DAY);
}

/** `a - b` 的天数差（正数表示 a 在 b 之后）。 */
export function diffLocalDays(a: LocalDate, b: LocalDate): number {
  return Math.round((localDateToUtcMidnight(a) - localDateToUtcMidnight(b)) / MS_PER_DAY);
}

/** 星期几，0 = 周日 … 6 = 周六。 */
export function weekdayOf(date: LocalDate): number {
  return new Date(localDateToUtcMidnight(date)).getUTCDay();
}

/**
 * 某时刻在指定时区相对 UTC 的偏移毫秒数（东八区为 +28800000）。
 *
 * 用"把墙上时间当成 UTC 再相减"的方式求得，避免依赖本机时区。
 */
function timeZoneOffsetMs(instantMs: number, timeZone: string): number {
  const alignedMs = Math.floor(instantMs / 1000) * 1000;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(alignedMs));

  const pick = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  const wallClockAsUtc = Date.UTC(
    pick("year"),
    pick("month") - 1,
    pick("day"),
    pick("hour"),
    pick("minute"),
    pick("second"),
  );

  return wallClockAsUtc - alignedMs;
}

/**
 * 「某时区的某天某点」→ UTC 时刻。
 *
 * 两次逼近：先用偏移猜一次，再用猜测结果的偏移修正。这样 DST 切换日也能落到正确瞬间
 * （跳过/重复的墙上时间会落到该日实际存在的边界上）。
 */
export function localTimeToUtc(date: LocalDate, hour: number, timeZone: string): Date {
  const naiveUtcMs = localDateToUtcMidnight(date) + hour * MS_PER_HOUR;

  const firstOffset = timeZoneOffsetMs(naiveUtcMs, timeZone);
  const candidateMs = naiveUtcMs - firstOffset;

  const secondOffset = timeZoneOffsetMs(candidateMs, timeZone);
  if (secondOffset === firstOffset) {
    return new Date(candidateMs);
  }

  return new Date(naiveUtcMs - secondOffset);
}
