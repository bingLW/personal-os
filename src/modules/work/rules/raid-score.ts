/**
 * RAID 风险评分（phase1-design.md §4.4 + 主理人拍板 C1 override）。
 *
 * 零 IO 纯函数：
 * - 只有 type=RISK 才评分；其余三类一律 null，不套用概率模型。
 * - 公式分 = severity(1–4) × likelihood(1–3)。
 * - 有 `riskScoreOverride` 时以它作为最终 score，`basis` 明确写「人工调整」，
 *   并保留 `formulaScore` 供对照。
 */
import type { Likelihood, RaidType, Severity } from "@/modules/work/enums";

export const SEVERITY_WEIGHT: Record<Severity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

export const LIKELIHOOD_WEIGHT: Record<Likelihood, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
};

export type RiskBand = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type RiskScore = {
  /** 最终分数（有 override 时用它）。 */
  score: number;
  band: RiskBand;
  /** 面向用户的评分依据，RISK 且可评分时必非空。 */
  basis: string;
  /** 公式分，供人工调整后对照；缺输入时为 null。 */
  formulaScore: number | null;
  overridden: boolean;
};

export type ComputeRiskScoreInput = {
  type: RaidType;
  severity: Severity | null;
  likelihood: Likelihood | null;
  riskScoreOverride?: number | null;
};

/** 公式分值域是 {1,2,3,4,6,8,9,12}；override 可能落在 5/7/10/11，按数值分档。 */
export function riskBand(score: number): RiskBand {
  if (score <= 3) return "LOW";
  if (score <= 6) return "MEDIUM";
  if (score <= 9) return "HIGH";
  return "CRITICAL";
}

/**
 * 非 RISK 一律返回 null；RISK 缺 severity/likelihood 且无 override 时也返回 null。
 * 非 RISK 传 likelihood/override 的拒绝由 service 负责（400）。
 */
export function computeRiskScore(input: ComputeRiskScoreInput): RiskScore | null {
  if (input.type !== "RISK") {
    return null;
  }

  const severity = input.severity;
  const likelihood = input.likelihood;
  let severityWeight = 0;
  let likelihoodWeight = 0;
  let formulaScore: number | null = null;

  if (severity !== null && likelihood !== null) {
    severityWeight = SEVERITY_WEIGHT[severity];
    likelihoodWeight = LIKELIHOOD_WEIGHT[likelihood];
    formulaScore = severityWeight * likelihoodWeight;
  }

  const override = input.riskScoreOverride ?? null;
  if (override === null && formulaScore === null) {
    return null;
  }

  const pairText =
    formulaScore === null
      ? "严重度/可能性不完整"
      : `${severity}(${severityWeight}) × ${likelihood}(${likelihoodWeight})`;

  if (override !== null) {
    const formulaText =
      formulaScore === null
        ? `缺少输入，无公式分（${pairText}）`
        : `公式分 ${formulaScore}（${pairText}）`;
    return {
      score: override,
      band: riskBand(override),
      basis: `人工调整 ${override}；${formulaText}`,
      formulaScore,
      overridden: true,
    };
  }

  return {
    score: formulaScore as number,
    band: riskBand(formulaScore as number),
    basis: `${pairText} = ${formulaScore}`,
    formulaScore,
    overridden: false,
  };
}
