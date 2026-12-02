"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "./Button";
import { Input } from "./Input";
import { Select } from "./Select";

/**
 * 筛选栏（phase1-design.md §6.2）。
 *
 * 服务端分页依赖 URL，因此筛选条件必须写进 searchParams 而不是组件 state。
 * 这里用 `initialValues`（由 RSC 从 `searchParams` 读出后传入）初始化控件，
 * 提交时重建完整 query 并把 `page` 归 1 —— 避免筛选后停在第 5 页看到空结果。
 *
 * 不用 `useSearchParams()`：那会让静态渲染需要 Suspense 边界；本项目的页面
 * 都是 `force-dynamic`，由服务端直接传初值更简单。
 */
export type FilterField =
  | { key: string; label: string; kind: "text"; placeholder?: string }
  | {
      key: string;
      label: string;
      kind: "select";
      options: readonly { value: string; label: string }[];
    };

export type FilterBarProps = {
  fields: readonly FilterField[];
  initialValues: Readonly<Record<string, string>>;
};

export function FilterBar({ fields, initialValues }: FilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [values, setValues] = useState<Record<string, string>>({ ...initialValues });

  function apply(next: Record<string, string>): void {
    const params = new URLSearchParams();
    for (const field of fields) {
      const value = next[field.key] ?? "";
      if (value !== "") {
        params.set(field.key, value);
      }
    }
    params.delete("page");
    const query = params.toString();
    router.push(query === "" ? pathname : `${pathname}?${query}`);
  }

  return (
    <form
      className="border-border bg-surface grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
        apply(values);
      }}
    >
      {fields.map((field) => {
        const value = values[field.key] ?? "";
        return (
          <label key={field.key} className="block min-w-0 space-y-1">
            <span className="text-ink-subtle text-xs font-medium">{field.label}</span>
            {field.kind === "select" ? (
              <Select
                value={value}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              >
                <option value="">全部</option>
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                type="search"
                value={value}
                placeholder={field.placeholder}
                onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
              />
            )}
          </label>
        );
      })}

      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4 lg:justify-end">
        <Button type="submit" className="min-w-24">
          筛选
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const cleared: Record<string, string> = {};
            setValues(cleared);
            apply(cleared);
          }}
        >
          重置
        </Button>
      </div>
    </form>
  );
}
