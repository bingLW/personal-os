/**
 * 力量训练容量（A02）。
 *
 * 口径：`重量 × 次数`，**只纳入重量与次数齐全、且单位可识别的组**。
 * - `lb` 按 `1 lb = 0.45359237 kg` 换算；
 * - 单位缺失的组不计入容量，但单独计数（`excludedSets`），让人知道有数据被排除；
 * - 有氧/骑行的组没有重量或次数，天然不计入，也不计入排除数。
 */
export const LB_TO_KG = 0.45359237;

export type VolumeSetInput = {
  weight: number | null;
  weightUnit: string | null;
  reps: number | null;
};

export type VolumeResult = {
  totalKg: number;
  includedSets: number;
  excludedSets: number;
};

export function setVolumeKg(set: VolumeSetInput): number | null {
  if (set.weight === null || set.reps === null) {
    return null;
  }
  if (set.weightUnit === "kg") {
    return set.weight * set.reps;
  }
  if (set.weightUnit === "lb") {
    return set.weight * LB_TO_KG * set.reps;
  }
  return null;
}

export function computeStrengthVolume(sets: readonly VolumeSetInput[]): VolumeResult {
  let totalKg = 0;
  let includedSets = 0;
  let excludedSets = 0;

  for (const set of sets) {
    const volume = setVolumeKg(set);
    if (volume === null) {
      if (set.weight !== null && set.reps !== null) {
        excludedSets += 1;
      }
      continue;
    }
    totalKg += volume;
    includedSets += 1;
  }

  return {
    totalKg: Math.round(totalKg * 10) / 10,
    includedSets,
    excludedSets,
  };
}
