"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson } from "@/lib/api/client";
import {
  PERCEIVED_EFFORT_MAX,
  PERCEIVED_EFFORT_MIN,
  WORKOUT_TYPES,
  WORKOUT_TYPE_LABELS,
  type WorkoutType,
} from "@/modules/fitness/schemas";
import { SetEditor, createEmptySetDraft, type SetDraft } from "./SetEditor";

export type SessionFormProps = {
  /** 服务端按 owner 时区算好的今天（YYYY-MM-DD），不要在客户端用 `new Date()` 推算。 */
  todayLocalDate: string;
  /** 动作库已有名称，仅用于输入联想。 */
  exerciseNames: readonly string[];
};

/** 把表单草稿装配成请求体；日期只传 `YYYY-MM-DD`，单位默认 kg。 */
function buildSets(
  sets: readonly SetDraft[],
): { ok: true; value: Record<string, unknown>[] } | { ok: false; message: string } {
  const value: Record<string, unknown>[] = [];

  for (let index = 0; index < sets.length; index += 1) {
    const set = sets[index];
    if (set === undefined) {
      continue;
    }
    const name = set.exerciseName.trim();
    if (name === "") {
      return { ok: false, message: `第 ${index + 1} 组缺少动作名称` };
    }

    const item: Record<string, unknown> = { exerciseName: name, setOrder: index + 1 };

    if (set.weight.trim() !== "") {
      const weight = Number(set.weight);
      if (!Number.isFinite(weight) || weight < 0) {
        return { ok: false, message: `第 ${index + 1} 组的重量不合法` };
      }
      item.weight = weight;
      item.weightUnit = set.weightUnit;
    }

    if (set.reps.trim() !== "") {
      const reps = Number(set.reps);
      if (!Number.isInteger(reps) || reps < 1 || reps > 1000) {
        return { ok: false, message: `第 ${index + 1} 组的次数必须是 1–1000 的整数` };
      }
      item.reps = reps;
    }

    if (set.durationSeconds.trim() !== "") {
      const seconds = Number(set.durationSeconds);
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
        return { ok: false, message: `第 ${index + 1} 组的时长不合法` };
      }
      item.durationSeconds = seconds;
    }

    if (set.distance.trim() !== "") {
      const distance = Number(set.distance);
      if (!Number.isFinite(distance) || distance < 0) {
        return { ok: false, message: `第 ${index + 1} 组的距离不合法` };
      }
      item.distance = distance;
      item.distanceUnit = set.distanceUnit;
    }

    value.push(item);
  }

  return { ok: true, value };
}

/**
 * 新建训练表单（T26）。
 *
 * - 类型 / 日期 / 时长 / 主观强度 + 至少一组动作都在首屏，无需先滚动找控件；
 * - 日期直接用 `type="date"` 的 `YYYY-MM-DD`，不读浏览器时区；
 * - 单位默认 `kg` / `km`（服务端不会补默认值）。
 */
export function SessionForm({ todayLocalDate, exerciseNames }: SessionFormProps) {
  const router = useRouter();
  const [workoutType, setWorkoutType] = useState<WorkoutType>("STRENGTH");
  const [occurredLocalDate, setOccurredLocalDate] = useState(todayLocalDate);
  const [durationMinutes, setDurationMinutes] = useState("");
  const [perceivedEffort, setPerceivedEffort] = useState("");
  const [notes, setNotes] = useState("");
  const [sets, setSets] = useState<SetDraft[]>(() => [createEmptySetDraft()]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function reset(): void {
    setWorkoutType("STRENGTH");
    setOccurredLocalDate(todayLocalDate);
    setDurationMinutes("");
    setPerceivedEffort("");
    setNotes("");
    setSets([createEmptySetDraft()]);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setMessage("");
    setError("");

    if (occurredLocalDate === "") {
      setError("请选择训练日期");
      return;
    }

    const built = buildSets(sets);
    if (!built.ok) {
      setError(built.message);
      return;
    }

    const body: Record<string, unknown> = {
      workoutType,
      occurredLocalDate,
      sets: built.value,
    };
    if (durationMinutes.trim() !== "") {
      body.durationMinutes = Number(durationMinutes);
    }
    if (perceivedEffort.trim() !== "") {
      body.perceivedEffort = Number(perceivedEffort);
    }
    if (notes.trim() !== "") {
      body.notes = notes.trim();
    }

    setBusy(true);
    const result = await postJson("/api/fitness/sessions", body);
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

    reset();
    setMessage("训练已创建");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="训练类型">
          {(control) => (
            <Select
              {...control}
              value={workoutType}
              onChange={(event) => setWorkoutType(event.target.value as WorkoutType)}
            >
              {WORKOUT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {WORKOUT_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="训练日期" required hint="按你在设置页选择的时区解释">
          {(control) => (
            <Input
              {...control}
              type="date"
              value={occurredLocalDate}
              onChange={(event) => setOccurredLocalDate(event.target.value)}
            />
          )}
        </Field>

        <Field label="时长（分钟）" hint="可选，1–1440">
          {(control) => (
            <Input
              {...control}
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              step={1}
              value={durationMinutes}
              placeholder="例如：45"
              onChange={(event) => setDurationMinutes(event.target.value)}
            />
          )}
        </Field>

        <Field label="主观强度" hint={`可选，${PERCEIVED_EFFORT_MIN}–${PERCEIVED_EFFORT_MAX}`}>
          {(control) => (
            <Input
              {...control}
              type="number"
              inputMode="numeric"
              min={PERCEIVED_EFFORT_MIN}
              max={PERCEIVED_EFFORT_MAX}
              step={1}
              value={perceivedEffort}
              placeholder={`${PERCEIVED_EFFORT_MIN}–${PERCEIVED_EFFORT_MAX}`}
              onChange={(event) => setPerceivedEffort(event.target.value)}
            />
          )}
        </Field>
      </div>

      <details className="text-sm">
        <summary className="text-ink-muted flex min-h-11 cursor-pointer items-center text-xs">
          备注（可选）
        </summary>
        <div className="pt-1">
          <Field label="备注" hint="可选，最多 1000 字">
            {(control) => (
              <Input
                {...control}
                value={notes}
                maxLength={1000}
                placeholder="今天的状态、感受…"
                onChange={(event) => setNotes(event.target.value)}
              />
            )}
          </Field>
        </div>
      </details>

      <div className="space-y-2">
        <p className="text-ink text-sm font-medium">动作组</p>
        <SetEditor sets={sets} exerciseNames={exerciseNames} onChange={setSets} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建训练"}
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
