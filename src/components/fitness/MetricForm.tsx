"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson } from "@/lib/api/client";
import {
  BODY_METRIC_TYPES,
  BODY_METRIC_TYPE_LABELS,
  DEFAULT_BODY_METRIC_UNITS,
  type BodyMetricType,
} from "@/modules/fitness/schemas";

export type MetricFormProps = {
  /** 服务端按 owner 时区算好的今天（YYYY-MM-DD）。 */
  todayLocalDate: string;
};

/**
 * 身体指标录入表单（T26）。
 *
 * - 类型切换时把单位预填成推荐值（体重 kg、体脂 %、腰围/胸围 cm），用户可手改；
 * - 日期只传 `YYYY-MM-DD`，不读浏览器时区。
 */
export function MetricForm({ todayLocalDate }: MetricFormProps) {
  const router = useRouter();
  const [metricType, setMetricType] = useState<BodyMetricType>("WEIGHT");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState(DEFAULT_BODY_METRIC_UNITS.WEIGHT);
  const [measuredLocalDate, setMeasuredLocalDate] = useState(todayLocalDate);
  const [method, setMethod] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function changeType(next: BodyMetricType): void {
    setMetricType(next);
    setUnit(DEFAULT_BODY_METRIC_UNITS[next]);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setMessage("");
    setError("");

    if (value.trim() === "") {
      setError("请填写数值");
      return;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      setError("数值必须是非负数");
      return;
    }
    if (unit.trim() === "") {
      setError("请填写单位");
      return;
    }
    if (measuredLocalDate === "") {
      setError("请选择测量日期");
      return;
    }

    setBusy(true);
    const result = await postJson("/api/fitness/metrics", {
      metricType,
      value: numeric,
      unit: unit.trim(),
      measuredLocalDate,
      ...(method.trim() === "" ? {} : { method: method.trim() }),
    });
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      const fieldMessages = result.fieldErrors === undefined
        ? []
        : Object.values(result.fieldErrors).flat();
      setError(fieldMessages.length > 0 ? fieldMessages.join("；") : result.message);
      return;
    }

    setValue("");
    setMethod("");
    setMessage("已记录");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="指标类型">
          {(control) => (
            <Select
              {...control}
              value={metricType}
              onChange={(event) => changeType(event.target.value as BodyMetricType)}
            >
              {BODY_METRIC_TYPES.map((type) => (
                <option key={type} value={type}>
                  {BODY_METRIC_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="测量日期" required hint="按你在设置页选择的时区解释">
          {(control) => (
            <Input
              {...control}
              type="date"
              value={measuredLocalDate}
              onChange={(event) => setMeasuredLocalDate(event.target.value)}
            />
          )}
        </Field>

        <Field label="数值" required>
          {(control) => (
            <Input
              {...control}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={value}
              placeholder="例如：70.5"
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>

        <Field label="单位" required hint="最多 10 个字符">
          {(control) => (
            <Input
              {...control}
              value={unit}
              maxLength={10}
              placeholder="kg / % / cm"
              onChange={(event) => setUnit(event.target.value)}
            />
          )}
        </Field>
      </div>

      <Field label="测量方式" hint="可选，例如：早晨空腹">
        {(control) => (
          <Input
            {...control}
            value={method}
            maxLength={100}
            placeholder="可选"
            onChange={(event) => setMethod(event.target.value)}
          />
        )}
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "记录中…" : "记录指标"}
        </Button>
        {message === "" ? null : (
          <p role="status" className="text-success text-sm">
            {message}
          </p>
        )}
        {error === "" ? null : (
          <p role="alert" className="text-danger text-sm break-words">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
