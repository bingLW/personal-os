import { cx } from "@/lib/cx";

export type SpinnerProps = {
  /** 供屏幕阅读器朗读的状态文字。 */
  label?: string;
  className?: string;
};

/** 加载指示器。纯装饰 + `role="status"` 文案，不依赖动画表达含义。 */
export function Spinner({ label = "加载中", className }: SpinnerProps) {
  return (
    <span role="status" aria-label={label} className={cx("inline-flex items-center", className)}>
      <span
        aria-hidden="true"
        className="border-current/30 border-t-current inline-block size-4 animate-spin rounded-full border-2"
      />
    </span>
  );
}
