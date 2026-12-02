import { describe, expect, it } from "vitest";
import type { Likelihood, RaidType, Severity } from "@/modules/work/enums";
import { computeRiskScore, riskBand } from "@/modules/work/rules/raid-score";

/** phase1-design.md §4.4 全部 8 条向量。 */
const VECTORS: readonly {
  type: RaidType;
  severity: Severity | null;
  likelihood: Likelihood | null;
  score: number | null;
  band: string | null;
  basisHas?: string;
}[] = [
  { type: "RISK", severity: "CRITICAL", likelihood: "HIGH", score: 12, band: "CRITICAL" },
  { type: "RISK", severity: "HIGH", likelihood: "MEDIUM", score: 6, band: "MEDIUM", basisHas: "3) × MEDIUM(2)" },
  { type: "RISK", severity: "MEDIUM", likelihood: "HIGH", score: 6, band: "MEDIUM" },
  { type: "RISK", severity: "LOW", likelihood: "LOW", score: 1, band: "LOW" },
  { type: "RISK", severity: "HIGH", likelihood: null, score: null, band: null },
  { type: "ISSUE", severity: "CRITICAL", likelihood: "HIGH", score: null, band: null },
  { type: "ASSUMPTION", severity: "HIGH", likelihood: "MEDIUM", score: null, band: null },
  { type: "DEPENDENCY", severity: "HIGH", likelihood: "HIGH", score: null, band: null },
];

describe("computeRiskScore — §4.4 八条向量", () => {
  it.each(VECTORS)("$type / $severity / $likelihood", (vector) => {
    const result = computeRiskScore({
      type: vector.type,
      severity: vector.severity,
      likelihood: vector.likelihood,
    });
    if (vector.score === null) {
      expect(result).toBeNull();
      return;
    }
    expect(result?.score).toBe(vector.score);
    expect(result?.band).toBe(vector.band);
    expect(result?.basis.length).toBeGreaterThan(0);
    if (vector.basisHas !== undefined) {
      expect(result?.basis).toContain(vector.basisHas);
    }
  });
});

describe("computeRiskScore — 人工覆盖（主理人拍板）", () => {
  it("有 override 时用它作为最终 score，basis 写明人工调整并保留公式分", () => {
    const result = computeRiskScore({
      type: "RISK",
      severity: "HIGH",
      likelihood: "MEDIUM",
      riskScoreOverride: 11,
    });
    expect(result?.score).toBe(11);
    expect(result?.band).toBe("CRITICAL");
    expect(result?.formulaScore).toBe(6);
    expect(result?.overridden).toBe(true);
    expect(result?.basis).toContain("人工调整 11");
    expect(result?.basis).toContain("公式分 6");
    expect(result?.basis.length).toBeGreaterThan(0);
  });

  it("override 可单独评分，basis 不为空且公式分留空", () => {
    const result = computeRiskScore({
      type: "RISK",
      severity: null,
      likelihood: null,
      riskScoreOverride: 9,
    });
    expect(result?.score).toBe(9);
    expect(result?.formulaScore).toBeNull();
    expect(result?.basis).toContain("人工调整 9");
  });

  it("非 RISK 即使传 override 也不评分", () => {
    expect(
      computeRiskScore({
        type: "ISSUE",
        severity: "CRITICAL",
        likelihood: "HIGH",
        riskScoreOverride: 12,
      }),
    ).toBeNull();
  });
});

describe("riskBand", () => {
  it("分档覆盖 override 可能出现的所有数值", () => {
    expect(riskBand(1)).toBe("LOW");
    expect(riskBand(3)).toBe("LOW");
    expect(riskBand(4)).toBe("MEDIUM");
    expect(riskBand(6)).toBe("MEDIUM");
    expect(riskBand(7)).toBe("HIGH");
    expect(riskBand(9)).toBe("HIGH");
    expect(riskBand(10)).toBe("CRITICAL");
    expect(riskBand(12)).toBe("CRITICAL");
  });
});
