"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/Spinner";
import { patchJson } from "@/lib/api/client";
import { cx } from "@/lib/cx";
import type { PreferencesDto } from "@/modules/settings/dto";
import {
  LOCALE_OPTIONS,
  THEME_OPTIONS,
  WEEK_START_OPTIONS,
} from "@/modules/settings/labels";

/** 表单里周起始日是 `<select>` 的字符串值，提交前再转回数字。 */
type FormValues = {
  timezone: string;
  locale: string;
  weekStartsOn: number;
  theme: string;
};

export type PreferencesFormProps = {
  initial: PreferencesDto;
  /** 时区候选（由服务端用 `Intl.supportedValuesOf` 生成，保证与服务器 tzdata 一致）。 */
  timeZoneOptions: readonly string[];
};

function toFormValues(preferences: PreferencesDto): FormValues {
  return {
    timezone: preferences.timezone,
    locale: preferences.locale,
    weekStartsOn: preferences.weekStartsOn,
    theme: preferences.theme,
  };
}

/** 只挑出真正改动过的字段——PATCH 语义要求"没传就是不改"。 */
function buildPatch(baseline: FormValues, next: FormValues): Record<string, string | number> {
  const patch: Record<string, string | number> = {};
  if (next.timezone !== baseline.timezone) {
    patch.timezone = next.timezone;
  }
  if (next.locale !== baseline.locale) {
    patch.locale = next.locale;
  }
  if (next.weekStartsOn !== baseline.weekStartsOn) {
    patch.weekStartsOn = next.weekStartsOn;
  }
  if (next.theme !== baseline.theme) {
    patch.theme = next.theme;
  }
  return patch;
}

/**
 * 偏好设置表单。
 *
 * 行为约定：
 * - 只提交改动过的字段；没有改动时按钮禁用（避免无意义的 PATCH）
 * - 成功后在 `role="status"` 区域提示「已保存」，并 `router.refresh()` 让
 *   服务端组件（顶栏、dashboard）拿到新偏好
 * - 401 说明会话已失效，直接回登录页而不是显示"邮箱或密码不正确"
 */
export function PreferencesForm({ initial, timeZoneOptions }: PreferencesFormProps) {
  const router = useRouter();

  const [baseline, setBaseline] = useState<FormValues>(() => toFormValues(initial));
  const [values, setValues] = useState<FormValues>(() => toFormValues(initial));
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = useMemo(() => buildPatch(baseline, values), [baseline, values]);
  const dirty = Object.keys(patch).length > 0;

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]): void {
    setValues((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending || !dirty) {
      return;
    }

    setPending(true);
    setError(null);
    setSaved(false);

    const result = await patchJson<{ preferences: PreferencesDto }>("/api/settings", patch);

    if (!result.ok) {
      setPending(false);
      if (result.status === 401) {
        router.replace("/login");
        router.refresh();
        return;
      }
      setError(result.message);
      return;
    }

    const saved = toFormValues(result.data.preferences);
    setBaseline(saved);
    setValues(saved);
    setPending(false);
    setSaved(true);
    router.refresh();
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit} noValidate>
      <Field
        label="时区"
        hint="「今天」的边界按此时区计算，影响所有按日统计。"
        required
      >
        {(control) => (
          <Select
            {...control}
            name="timezone"
            value={values.timezone}
            onChange={(event) => update("timezone", event.target.value)}
            disabled={pending}
          >
            {timeZoneOptions.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="周起始日" hint="影响周视图与周复盘的分组边界。" required>
        {(control) => (
          <Select
            {...control}
            name="weekStartsOn"
            value={String(values.weekStartsOn)}
            onChange={(event) => update("weekStartsOn", Number(event.target.value))}
            disabled={pending}
          >
            {WEEK_START_OPTIONS.map((option) => (
              <option key={option.value} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="语言" hint="影响日期与数字的格式化文案。" required>
        {(control) => (
          <Select
            {...control}
            name="locale"
            value={values.locale}
            onChange={(event) => update("locale", event.target.value)}
            disabled={pending}
          >
            {LOCALE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <fieldset className="space-y-1.5">
        <legend className="text-ink block text-sm font-medium">主题</legend>
        <div className="flex flex-wrap gap-2">
          {THEME_OPTIONS.map((option) => {
            const checked = values.theme === option.value;
            return (
              <label
                key={option.value}
                className={cx(
                  "border-border bg-surface flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
                  "has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2",
                  checked ? "border-accent bg-accent-soft text-accent font-medium" : "text-ink",
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={option.value}
                  checked={checked}
                  onChange={() => update("theme", option.value)}
                  disabled={pending}
                  className="size-4"
                />
                {option.label}
              </label>
            );
          })}
        </div>
        <p className="text-ink-subtle text-xs leading-relaxed">
          主题偏好会被保存，但界面配色切换要等 Phase 1 才有实际效果。
        </p>
      </fieldset>

      {error === null ? null : (
        <p role="alert" className="bg-danger-soft text-danger rounded-md px-3 py-2 text-sm">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !dirty} aria-busy={pending}>
          {pending ? <Spinner label="正在保存" /> : null}
          {pending ? "正在保存…" : "保存偏好"}
        </Button>

        {saved ? (
          <p role="status" className="text-success text-sm">
            已保存
          </p>
        ) : null}

        {!dirty && !saved ? <p className="text-ink-subtle text-sm">没有未保存的改动</p> : null}
      </div>
    </form>
  );
}
