import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import type { RiskBand, RiskScore } from "@/modules/work/rules/raid-score";

const BAND_LABELS: Record<RiskBand, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
  CRITICAL: "严重",
};

const BAND_TONES: Record<RiskBand, StatusTone> = {
  LOW: "success",
  MEDIUM: "info",
  HIGH: "warning",
  CRITICAL: "danger",
};

/**
 * 风险分数徽章。
 *
 * 分数与 band 由服务端 DTO 的 `risk` 直接给出，前端不重算公式；
 * `basis` 通过 `title`（悬浮）与 `<details>`（点击/键盘展开）两种方式展示。
 * 非 RISK 或缺少评分输入时服务端返回 null，此处显示「—」，不展示任何分数。
 */
export function RiskScoreBadge({ risk }: { risk: RiskScore | null }) {
  if (risk === null) {
    return <span className="text-ink-subtle text-sm">—</span>;
  }

  const band = risk.band as RiskBand;
  return (
    <details className="min-w-0" title={risk.basis}>
      <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs">
        <StatusBadge tone={BAND_TONES[band] ?? "neutral"}>
          {BAND_LABELS[band] ?? band} {risk.score}
        </StatusBadge>
        <span className="text-ink-subtle whitespace-nowrap">依据</span>
      </summary>
      <p className="text-ink-muted bg-surface-muted mt-1 max-w-xs break-words rounded-md p-2 text-xs leading-relaxed">
        {risk.basis}
      </p>
    </details>
  );
}
