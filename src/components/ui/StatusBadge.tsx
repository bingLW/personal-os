import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

/**
 * 每个 tone 同时给出**颜色**与**默认文字**。
 * 颜色只做辅助，语义必须靠文字表达（色盲用户可读）。
 */
const TONE_STYLES: Record<StatusTone, { wrapper: string; dot: string; defaultLabel: string }> = {
  success: { wrapper: "bg-success-soft text-success", dot: "bg-success", defaultLabel: "正常" },
  warning: { wrapper: "bg-warning-soft text-warning", dot: "bg-warning", defaultLabel: "注意" },
  danger: { wrapper: "bg-danger-soft text-danger", dot: "bg-danger", defaultLabel: "异常" },
  info: { wrapper: "bg-info-soft text-info", dot: "bg-info", defaultLabel: "信息" },
  neutral: { wrapper: "bg-surface-muted text-ink-muted", dot: "bg-ink-subtle", defaultLabel: "未知" },
};

export type StatusBadgeProps = {
  tone?: StatusTone;
  /** 不传则用该 tone 的默认文字（仍保证有文字，不只靠颜色）。 */
  children?: ReactNode;
  className?: string;
};

/** 状态徽章：颜色 + 文字双编码。 */
export function StatusBadge({ tone = "neutral", children, className }: StatusBadgeProps) {
  const style = TONE_STYLES[tone];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        style.wrapper,
        className,
      )}
    >
      <span aria-hidden="true" className={cx("size-1.5 rounded-full", style.dot)} />
      {children ?? style.defaultLabel}
    </span>
  );
}
