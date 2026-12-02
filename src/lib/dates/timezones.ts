/**
 * 时区选项来源。
 *
 * **不维护白名单**（phase0-design.md §T08）：白名单会随 tzdata 更新而过期。
 * 一律问 `Intl.supportedValuesOf("timeZone")`，拿不到时才退回一个小集合。
 */

/** `Intl.supportedValuesOf` 不可用时的兜底集合（只覆盖常见时区，不追求完整）。 */
const FALLBACK_TIME_ZONES: readonly string[] = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Australia/Sydney",
];

/**
 * 全部合法 IANA 时区（升序，含 `UTC`）。
 *
 * 注意：规范明确把 `UTC` 排除在 `supportedValuesOf("timeZone")` 之外，
 * 所以这里主动补上——否则用户选不到 `UTC`，测试里也没法用它做基准。
 */
export function listTimeZones(): string[] {
  const supportedValuesOf = Intl.supportedValuesOf;
  if (typeof supportedValuesOf !== "function") {
    return [...FALLBACK_TIME_ZONES];
  }

  try {
    const zones = supportedValuesOf("timeZone");
    if (zones.length === 0) {
      return [...FALLBACK_TIME_ZONES];
    }
    return zones.includes("UTC") ? zones : ["UTC", ...zones];
  } catch {
    return [...FALLBACK_TIME_ZONES];
  }
}

/**
 * 保证 `timeZone` 出现在选项列表里。
 *
 * 用户当前时区可能不在系统 tzdata 中（例如 tzdata 升级后某别名被移除），
 * 这时仍要能显示出来，不能悄悄换成别的值。
 */
export function ensureTimeZoneOption(zones: readonly string[], timeZone: string): string[] {
  if (timeZone === "" || zones.includes(timeZone)) {
    return [...zones];
  }
  return [timeZone, ...zones];
}
