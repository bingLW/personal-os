"use client";

import { useId, type ReactNode } from "react";

/**
 * 传入给表单控件的无障碍属性，由 `Field` 统一生成，保证 `label` 与控件的关联不会写错。
 */
export type FieldControlProps = {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
};

export type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: (control: FieldControlProps) => ReactNode;
};

/**
 * 表单字段容器：`label` + 提示 + 错误。
 *
 * 无障碍要点：
 * - `<label htmlFor>` 与控件 `id` 严格对应
 * - 提示/错误通过 `aria-describedby` 关联到控件
 * - 错误容器 `role="alert"`，屏幕阅读器会在出现时朗读
 *
 * 用 render-prop 而不是 cloneElement，避免向子元素注入未知 props 造成的类型不安全。
 */
export function Field({ label, hint, error, required = false, children }: FieldProps) {
  const baseId = useId();
  const hintId = `${baseId}-hint`;
  const errorId = `${baseId}-error`;

  const describedBy =
    [hint === undefined ? null : hintId, error === undefined ? null : errorId]
      .filter((value): value is string => value !== null)
      .join(" ") || undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={baseId} className="text-ink block text-sm font-medium">
        {label}
        {required ? (
          <span className="text-danger ml-0.5" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>

      {children({
        id: baseId,
        "aria-describedby": describedBy,
        "aria-invalid": error === undefined ? undefined : true,
      })}

      {hint !== undefined && error === undefined ? (
        <p id={hintId} className="text-ink-subtle text-xs leading-relaxed">
          {hint}
        </p>
      ) : null}

      {error !== undefined ? (
        <p id={errorId} role="alert" className="text-danger text-xs leading-relaxed">
          {error}
        </p>
      ) : null}
    </div>
  );
}
