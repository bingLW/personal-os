"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import {
  DEFAULT_DISTANCE_UNIT,
  DEFAULT_WEIGHT_UNIT,
  DISTANCE_UNITS,
  WEIGHT_UNITS,
  type DistanceUnit,
  type WeightUnit,
} from "@/modules/fitness/schemas";

/**
 * 单条动作组的表单草稿。
 *
 * 数值字段用字符串保存（受控输入），提交时再转成数字，避免 `value={NaN}`。
 * 组号不存储：渲染时按数组下标 +1 派生，因此删除中间一组后序号自动重排（T26-2）。
 */
export type SetDraft = {
  key: string;
  exerciseName: string;
  weight: string;
  weightUnit: WeightUnit;
  reps: string;
  durationSeconds: string;
  distance: string;
  distanceUnit: DistanceUnit;
};

/** 供 SessionForm 与 SetEditor 共用的 datalist id（同页只渲染一个实例）。 */
export const EXERCISE_DATALIST_ID = "fitness-exercise-options";

/** 新建一条空动作组。单位默认取 `kg` / `km`（决策 D2：服务端不会补默认值）。 */
export function createEmptySetDraft(): SetDraft {
  return {
    key: crypto.randomUUID(),
    exerciseName: "",
    weight: "",
    weightUnit: DEFAULT_WEIGHT_UNIT,
    reps: "",
    durationSeconds: "",
    distance: "",
    distanceUnit: DEFAULT_DISTANCE_UNIT,
  };
}

export type SetEditorProps = {
  sets: readonly SetDraft[];
  /** 动作库已有名称，仅用于输入联想（提交的仍是 `exerciseName`，服务端按名 upsert）。 */
  exerciseNames: readonly string[];
  onChange: (next: SetDraft[]) => void;
};

/**
 * 动态动作组编辑器。
 *
 * 移动端优先：每组是纵向卡片（动作名独占一行 + 重量/单位/次数三列），
 * 时长与距离收进「更多」折叠区，保证 390px 首屏能放下表头 + 至少一组。
 */
export function SetEditor({ sets, exerciseNames, onChange }: SetEditorProps) {
  function update(index: number, patch: Partial<SetDraft>): void {
    onChange(sets.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  }

  function add(): void {
    onChange([...sets, createEmptySetDraft()]);
  }

  function remove(index: number): void {
    if (sets.length <= 1) {
      return;
    }
    onChange(sets.filter((_, position) => position !== index));
  }

  return (
    <div className="space-y-3">
      {sets.map((set, index) => (
        <fieldset key={set.key} className="border-border bg-surface-muted/40 rounded-md border p-3">
          <legend className="text-ink-subtle px-1 text-xs font-medium">第 {index + 1} 组</legend>

          <div className="space-y-2">
            <label className="block min-w-0 space-y-1">
              <span className="text-ink-subtle text-xs">动作名称</span>
              <Input
                list={EXERCISE_DATALIST_ID}
                value={set.exerciseName}
                maxLength={80}
                placeholder="例如：深蹲 / 跑步"
                onChange={(event) => update(index, { exerciseName: event.target.value })}
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block min-w-0 space-y-1">
                <span className="text-ink-subtle text-xs">重量</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={set.weight}
                  placeholder="0"
                  onChange={(event) => update(index, { weight: event.target.value })}
                />
              </label>
              <label className="block min-w-0 space-y-1">
                <span className="text-ink-subtle text-xs">单位</span>
                <Select
                  value={set.weightUnit}
                  onChange={(event) =>
                    update(index, { weightUnit: event.target.value as WeightUnit })
                  }
                >
                  {WEIGHT_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block min-w-0 space-y-1">
                <span className="text-ink-subtle text-xs">次数</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1000}
                  step={1}
                  value={set.reps}
                  placeholder="—"
                  onChange={(event) => update(index, { reps: event.target.value })}
                />
              </label>
            </div>

            <details className="text-sm">
              <summary className="text-ink-muted flex min-h-11 cursor-pointer items-center text-xs">
                更多（有氧 / 骑行：时长、距离）
              </summary>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="block min-w-0 space-y-1">
                  <span className="text-ink-subtle text-xs">时长(秒)</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={86400}
                    step={1}
                    value={set.durationSeconds}
                    placeholder="0"
                    onChange={(event) => update(index, { durationSeconds: event.target.value })}
                  />
                </label>
                <label className="block min-w-0 space-y-1">
                  <span className="text-ink-subtle text-xs">距离</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={set.distance}
                    placeholder="0"
                    onChange={(event) => update(index, { distance: event.target.value })}
                  />
                </label>
                <label className="block min-w-0 space-y-1">
                  <span className="text-ink-subtle text-xs">距离单位</span>
                  <Select
                    value={set.distanceUnit}
                    onChange={(event) =>
                      update(index, { distanceUnit: event.target.value as DistanceUnit })
                    }
                  >
                    {DISTANCE_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            </details>

            {sets.length > 1 ? (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  onClick={() => remove(index)}
                  aria-label={`删除第 ${index + 1} 组`}
                >
                  删除这组
                </Button>
              </div>
            ) : null}
          </div>
        </fieldset>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={add}>
          + 添加动作组
        </Button>
      </div>

      <datalist id={EXERCISE_DATALIST_ID}>
        {exerciseNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}
