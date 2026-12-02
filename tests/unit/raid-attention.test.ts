import { describe, expect, it } from "vitest";
import {
  HIGH_RISK_SCORE_PAIRS,
  RAID_ATTENTION_MIN_OVERRIDE,
  RAID_CLOSED_STATUSES,
  isRaidOpen,
  needsRaidAttention,
  raidAttentionReasons,
  type RaidAttentionInput,
} from "@/modules/work/rules/raid-attention";

/**
 * 「需关注 RAID」纯函数（phase1-design.md §3.7）。
 *
 * 这些用例是首页分区与 Prisma 条件的共同口径：改了阈值两边一起变。
 */
const NOW = new Date("2026-12-05T02:00:00.000Z");

function input(overrides: Partial<RaidAttentionInput> = {}): RaidAttentionInput {
  return {
    type: "RISK",
    severity: "LOW",
    likelihood: "LOW",
    riskScoreOverride: null,
    status: "OPEN",
    targetResolutionAt: null,
    ownerLabel: "我",
    ...overrides,
  };
}

describe("raidAttentionReasons — 三个命中条件", () => {
  it("公式分落在 HIGH/CRITICAL 档算高风险（CRITICAL×HIGH = 12）", () => {
    expect(raidAttentionReasons(input({ severity: "CRITICAL", likelihood: "HIGH" }), NOW)).toEqual([
      "HIGH_RISK",
    ]);
    // HIGH×HIGH = 9 → HIGH 档
    expect(raidAttentionReasons(input({ severity: "HIGH", likelihood: "HIGH" }), NOW)).toEqual([
      "HIGH_RISK",
    ]);
    // MEDIUM×MEDIUM = 4 → MEDIUM 档，不算
    expect(raidAttentionReasons(input({ severity: "MEDIUM", likelihood: "MEDIUM" }), NOW)).toEqual(
      [],
    );
  });

  it("人工评分 ≥ 阈值算高风险，且优先于公式分", () => {
    expect(RAID_ATTENTION_MIN_OVERRIDE).toBe(7);
    const overridden = input({
      severity: "LOW",
      likelihood: "LOW",
      riskScoreOverride: RAID_ATTENTION_MIN_OVERRIDE,
    });
    expect(raidAttentionReasons(overridden, NOW)).toEqual(["HIGH_RISK"]);
    // override 低于阈值时按 override 判定，公式分不再参与
    expect(raidAttentionReasons({ ...overridden, riskScoreOverride: 3 }, NOW)).toEqual([]);
  });

  it("非 RISK 不套用评分模型，即使 severity=CRITICAL 也不算高风险", () => {
    for (const type of ["ASSUMPTION", "ISSUE", "DEPENDENCY"] as const) {
      expect(
        raidAttentionReasons(input({ type, severity: "CRITICAL", likelihood: "HIGH" }), NOW),
      ).toEqual([]);
    }
  });

  it("目标解决日已过算命中，未来的不算", () => {
    const past = input({ targetResolutionAt: new Date("2026-12-01T00:00:00.000Z") });
    expect(raidAttentionReasons(past, NOW)).toEqual(["TARGET_OVERDUE"]);

    const future = input({ targetResolutionAt: new Date("2026-12-31T00:00:00.000Z") });
    expect(raidAttentionReasons(future, NOW)).toEqual([]);
  });

  it("没有责任方算命中（null 与空白字符串都算）", () => {
    expect(raidAttentionReasons(input({ ownerLabel: null }), NOW)).toEqual(["NO_OWNER"]);
    expect(raidAttentionReasons(input({ ownerLabel: "   " }), NOW)).toEqual(["NO_OWNER"]);
  });

  it("多个条件同时命中时按固定顺序返回全部原因", () => {
    expect(
      raidAttentionReasons(
        input({
          severity: "CRITICAL",
          likelihood: "HIGH",
          ownerLabel: null,
          targetResolutionAt: new Date("2026-12-01T00:00:00.000Z"),
        }),
        NOW,
      ),
    ).toEqual(["HIGH_RISK", "TARGET_OVERDUE", "NO_OWNER"]);
  });

  it("CLOSED / ACCEPTED 一律不算，无论其它条件多严重", () => {
    expect([...RAID_CLOSED_STATUSES]).toEqual(["CLOSED", "ACCEPTED"]);
    for (const status of RAID_CLOSED_STATUSES) {
      expect(
        raidAttentionReasons(
          input({
            status,
            severity: "CRITICAL",
            likelihood: "HIGH",
            ownerLabel: null,
            targetResolutionAt: new Date("2026-12-01T00:00:00.000Z"),
          }),
          NOW,
        ),
      ).toEqual([]);
      expect(isRaidOpen(status)).toBe(false);
    }
    expect(isRaidOpen("MITIGATED")).toBe(true);
  });
});

describe("HIGH_RISK_SCORE_PAIRS — 由权重表推导", () => {
  it("只含 HIGH/CRITICAL 档组合，且不含低档组合", () => {
    // 权重：severity 1–4 × likelihood 1–3 → 9 即 HIGH 档，8/12 亦为 HIGH/CRITICAL
    expect(HIGH_RISK_SCORE_PAIRS).toHaveLength(3);
    expect(HIGH_RISK_SCORE_PAIRS).toContainEqual({ severity: "HIGH", likelihood: "HIGH" });
    expect(HIGH_RISK_SCORE_PAIRS).toContainEqual({ severity: "CRITICAL", likelihood: "MEDIUM" });
    expect(HIGH_RISK_SCORE_PAIRS).toContainEqual({ severity: "CRITICAL", likelihood: "HIGH" });
    expect(HIGH_RISK_SCORE_PAIRS).not.toContainEqual({ severity: "LOW", likelihood: "HIGH" });
    expect(HIGH_RISK_SCORE_PAIRS).not.toContainEqual({ severity: "MEDIUM", likelihood: "MEDIUM" });
  });
});

describe("needsRaidAttention — 便捷判断", () => {
  it("原因非空即为 true", () => {
    expect(needsRaidAttention(input(), NOW)).toBe(false);
    expect(needsRaidAttention(input({ ownerLabel: null }), NOW)).toBe(true);
  });
});
