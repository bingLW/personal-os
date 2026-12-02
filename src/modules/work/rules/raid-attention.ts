/**
 * 「需要关注的 RAID」判定（phase1-design.md §3.7 `attentionRaid`）。
 *
 * 零 IO 纯函数，被两处共用，避免"首页列表"与"首页筛选条件"各写一套阈值：
 * - `dashboard-service` 用 `HIGH_RISK_SCORE_PAIRS` / `RAID_ATTENTION_MIN_OVERRIDE`
 *   生成 Prisma 条件（数据库侧筛选 + 精确 count）；
 * - 首页用 `raidAttentionReasons()` 展示**为什么**被标为需关注。
 *
 * 需关注 = 状态未终结（CLOSED / ACCEPTED 之外）且满足任一：
 * ① 高风险：RISK 的最终评分落在 HIGH / CRITICAL 档；
 * ② 目标解决日已过（`targetResolutionAt < now`）；
 * ③ 没有责任方（`ownerLabel` 为空）。
 *
 * 评分档位来自 `raid-score.ts` 的 `riskBand()`，不在这里重写阈值。
 */
import type { Likelihood, RaidStatus, RaidType, Severity } from "@/modules/work/enums";
import { LIKELIHOOD_WEIGHT, SEVERITY_WEIGHT, riskBand } from "./raid-score";

/** 已终结、不再需要关注的 RAID 状态。 */
export const RAID_CLOSED_STATUSES: readonly RaidStatus[] = ["CLOSED", "ACCEPTED"];

/** 「需关注」需要展示的未终结状态（用于 Prisma `notIn` 的反面）。 */
export const RAID_ATTENTION_STATUSES: readonly RaidStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_EXTERNAL",
  "MITIGATED",
];

/** 人工评分 ≥ 该值即落在 HIGH 档（7–9）或 CRITICAL 档（10–12）。 */
export const RAID_ATTENTION_MIN_OVERRIDE = 7;

export type RaidAttentionReason = "HIGH_RISK" | "TARGET_OVERDUE" | "NO_OWNER";

export const RAID_ATTENTION_REASON_LABELS: Record<RaidAttentionReason, string> = {
  HIGH_RISK: "高风险",
  TARGET_OVERDUE: "目标日已过",
  NO_OWNER: "无责任方",
};

export type RaidAttentionInput = {
  type: RaidType;
  severity: Severity | null;
  likelihood: Likelihood | null;
  riskScoreOverride: number | null;
  status: RaidStatus;
  targetResolutionAt: Date | null;
  ownerLabel: string | null;
};

/**
 * 公式分落在 HIGH / CRITICAL 的 (severity, likelihood) 组合。
 *
 * 由权重表推导，不在 SQL 里硬编码 8/9/12——若将来改权重或分档，这里自动跟随。
 */
export const HIGH_RISK_SCORE_PAIRS: readonly { severity: Severity; likelihood: Likelihood }[] = (() => {
  const pairs: { severity: Severity; likelihood: Likelihood }[] = [];
  for (const severity of Object.keys(SEVERITY_WEIGHT) as Severity[]) {
    for (const likelihood of Object.keys(LIKELIHOOD_WEIGHT) as Likelihood[]) {
      const band = riskBand(SEVERITY_WEIGHT[severity] * LIKELIHOOD_WEIGHT[likelihood]);
      if (band === "HIGH" || band === "CRITICAL") {
        pairs.push({ severity, likelihood });
      }
    }
  }
  return pairs;
})();

/** 状态是否仍需要关注。 */
export function isRaidOpen(status: RaidStatus): boolean {
  return !RAID_CLOSED_STATUSES.includes(status);
}

/**
 * 列出该 RAID 被标为「需关注」的全部原因（空数组 = 不需要关注）。
 *
 * 只对 RISK 计算高风险：其余三类没有评分模型（C1），不能靠 severity 推断。
 */
export function raidAttentionReasons(
  input: RaidAttentionInput,
  now: Date,
): RaidAttentionReason[] {
  if (!isRaidOpen(input.status)) {
    return [];
  }

  const reasons: RaidAttentionReason[] = [];

  if (input.type === "RISK") {
    const override = input.riskScoreOverride;
    if (override !== null) {
      const band = riskBand(override);
      if (band === "HIGH" || band === "CRITICAL") {
        reasons.push("HIGH_RISK");
      }
    } else if (input.severity !== null && input.likelihood !== null) {
      const score = SEVERITY_WEIGHT[input.severity] * LIKELIHOOD_WEIGHT[input.likelihood];
      const band = riskBand(score);
      if (band === "HIGH" || band === "CRITICAL") {
        reasons.push("HIGH_RISK");
      }
    }
  }

  if (input.targetResolutionAt !== null && input.targetResolutionAt.getTime() < now.getTime()) {
    reasons.push("TARGET_OVERDUE");
  }

  if (input.ownerLabel === null || input.ownerLabel.trim() === "") {
    reasons.push("NO_OWNER");
  }

  return reasons;
}

/** 便捷判断：是否需要关注。 */
export function needsRaidAttention(input: RaidAttentionInput, now: Date): boolean {
  return raidAttentionReasons(input, now).length > 0;
}
