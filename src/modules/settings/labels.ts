/**
 * 偏好相关的展示文案与选项。
 *
 * 放在模块里而不是组件里，是因为服务端页面（dashboard / settings）与客户端表单
 * 都要用同一套 label，避免两处各写一份导致文案漂移。
 */

export type SelectOption<T extends string | number> = {
  value: T;
  label: string;
};

/** 周起始日：0 = 周日 … 6 = 周六（与 `WeekStartsOn` 一致）。 */
export const WEEK_START_OPTIONS: readonly SelectOption<number>[] = [
  { value: 0, label: "周日" },
  { value: 1, label: "周一" },
  { value: 2, label: "周二" },
  { value: 3, label: "周三" },
  { value: 4, label: "周四" },
  { value: 5, label: "周五" },
  { value: 6, label: "周六" },
];

export function weekStartsOnLabel(value: number): string {
  const hit = WEEK_START_OPTIONS.find((option) => option.value === value);
  return hit?.label ?? `第 ${value} 天`;
}

/** 主题（SQLite 无 enum，取值由应用层约束）。 */
export const THEME_OPTIONS: readonly SelectOption<string>[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export function themeLabel(value: string): string {
  const hit = THEME_OPTIONS.find((option) => option.value === value);
  return hit?.label ?? value;
}

/** 界面语言（Phase 0 只影响日期文案的格式化）。 */
export const LOCALE_OPTIONS: readonly SelectOption<string>[] = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en-US", label: "English (US)" },
  { value: "ja-JP", label: "日本語" },
];

export function localeLabel(value: string): string {
  const hit = LOCALE_OPTIONS.find((option) => option.value === value);
  return hit?.label ?? value;
}
