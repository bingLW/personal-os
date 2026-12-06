import type { DistributionItemDto } from "../dto";

/** 计数 / 分档 / 取整这类零 IO 规则（A02），全部可在单测里直接断言。 */

export function countValues(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

/**
 * 固定枚举顺序的分布。
 *
 * 固定键即使计数为 0 也保留：分析页需要让人看到"这一类确实是 0"，
 * 而不是在列表里消失后用"没数据"误导。
 */
export function fixedDistribution(
  keys: readonly string[],
  labels: Record<string, string>,
  counts: ReadonlyMap<string, number>,
): DistributionItemDto[] {
  return keys.map((key) => ({
    key,
    label: labels[key] ?? key,
    count: counts.get(key) ?? 0,
  }));
}

export const RAID_AGING_BUCKETS = [
  { key: "0-7", label: "0–7 天", minDays: 0, maxDays: 7 },
  { key: "8-30", label: "8–30 天", minDays: 8, maxDays: 30 },
  { key: "31-90", label: "31–90 天", minDays: 31, maxDays: 90 },
  { key: "90+", label: "90 天以上", minDays: 91, maxDays: Number.POSITIVE_INFINITY },
] as const;

export function agingDays(identifiedAt: Date, now: Date): number {
  const diff = now.getTime() - identifiedAt.getTime();
  return diff <= 0 ? 0 : Math.floor(diff / 86_400_000);
}

export function raidAgingDistribution(
  identifiedAts: readonly Date[],
  now: Date,
): DistributionItemDto[] {
  return RAID_AGING_BUCKETS.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    count: identifiedAts.filter((identifiedAt) => {
      const days = agingDays(identifiedAt, now);
      return days >= bucket.minDays && days <= bucket.maxDays;
    }).length,
  }));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
