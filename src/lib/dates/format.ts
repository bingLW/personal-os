import { localDateToUtcMidnight, type LocalDate } from "./local-date";

/** 应用默认语言（与 `OwnerAccount.locale` 默认值一致）。 */
const DEFAULT_LOCALE = "zh-CN";

/**
 * 按指定时区格式化某一时刻。
 *
 * `locale` 放在最后一个可选参数上，是为了保持 §6.2 的签名 `(instant, timeZone, options?)`
 * 不变的同时支持多语言。
 */
export function formatInTimeZone(
  instant: Date,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = {},
  locale: string = DEFAULT_LOCALE,
): string {
  return new Intl.DateTimeFormat(locale, { timeZone, ...options }).format(instant);
}

/**
 * `YYYY-MM-DD` → 人类可读日期，如 `2026-12-01` → `2026年12月1日`。
 *
 * 用 UTC 时区格式化"UTC 零点的 Date"，这样无论服务器本机时区是什么，
 * 输出的都是字符串里那一天本身。
 */
export function formatLocalDateHuman(date: LocalDate, locale: string = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(localDateToUtcMidnight(date)));
}

/** `YYYY-MM-DD` → 星期几的中文名，如 `星期二`。 */
export function formatLocalDateWeekday(date: LocalDate, locale: string = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(localDateToUtcMidnight(date)));
}
