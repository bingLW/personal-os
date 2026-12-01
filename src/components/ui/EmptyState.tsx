import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type EmptyStateProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

/**
 * 空状态。
 *
 * 刻意**不**展示任何占位数字/进度/图表——Phase 0 没有业务数据，
 * 展示 0 分会让人误以为已有统计能力（T07 硬要求）。
 */
export function EmptyState({ title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cx(
        "border-border bg-surface-muted/60 flex flex-col items-center rounded-lg border border-dashed px-6 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="bg-accent-soft text-accent mb-4 flex size-10 items-center justify-center rounded-full"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M12 5v14M5 12h14" strokeLinecap="round" />
        </svg>
      </span>

      <p className="text-ink text-sm font-medium">{title}</p>
      {description === undefined ? null : (
        <p className="text-ink-muted mt-2 max-w-md text-sm leading-relaxed">{description}</p>
      )}
      {action === undefined ? null : <div className="mt-5">{action}</div>}
    </div>
  );
}
