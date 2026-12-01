import type { InputHTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

/**
 * 基础输入框。`min-h-11` = 44px，满足触控目标高度要求。
 * 校验失败时由 `Field` 注入 `aria-invalid`，这里用 `aria-invalid:` 变体给出视觉反馈。
 */
export function Input({ className, ...rest }: InputProps) {
  return (
    <input
      className={cx(
        "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-11 w-full rounded-md border px-3 text-base",
        "focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        "aria-invalid:border-danger",
        "disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...rest}
    />
  );
}
