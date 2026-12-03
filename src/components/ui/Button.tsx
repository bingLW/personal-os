import type { ButtonHTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
/** 两种尺寸都满足 ≥44px 触控高度（WCAG 2.5.5 / T07 验收）。 */
export type ButtonSize = "md" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border border-transparent bg-accent text-white hover:bg-accent-hover active:bg-accent-hover",
  secondary: "border border-border bg-surface text-ink hover:bg-surface-muted",
  ghost: "border border-transparent bg-transparent text-ink-muted hover:bg-surface-muted",
  /** 不可逆操作（删除）：只用在确认按钮上，入口按钮仍用 ghost/secondary。 */
  danger: "border border-transparent bg-danger text-white hover:bg-danger/90 active:bg-danger/80",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "min-h-11 px-4 text-sm",
  lg: "min-h-12 px-5 text-base",
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

/**
 * 基础按钮。
 *
 * - 默认 `type="button"`，避免在表单里意外触发提交（需要提交时显式传 `type="submit"`）
 * - `disabled` 时降透明度并禁用指针，配合 `aria-busy` 表达 loading
 * - 键盘焦点用 `focus-visible` 环，不干扰鼠标点击
 */
export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors",
        "focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    />
  );
}
