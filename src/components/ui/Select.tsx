import type { SelectHTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

/**
 * 原生 `<select>` 的样式封装。
 *
 * 与 `Input` 保持一致：`min-h-11`（44px）满足触控目标要求，
 * 由 `Field` 注入 `aria-invalid` 时给出危险色边框。
 *
 * 用原生控件而不是自绘下拉：移动端原生选择器可用性更好，且天然支持键盘。
 */
export function Select({ className, children, ...rest }: SelectProps) {
  return (
    <select
      className={cx(
        "border-border bg-surface text-ink block min-h-11 w-full rounded-md border px-3 text-base",
        "focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        "aria-invalid:border-danger",
        "disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}
