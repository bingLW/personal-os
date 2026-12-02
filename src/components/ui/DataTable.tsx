import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import type { PageMeta } from "@/lib/pagination";
import { EmptyState } from "./EmptyState";

/**
 * 展示型表格（phase1-design.md §6.2）。
 *
 * 刻意不引入 TanStack Table：服务端已排好序、筛好选，客户端不需要排序引擎。
 * - `md` 以上：桌面表格（横向滚动只在表格内部发生，不撑破页面）
 * - `md` 以下：卡片列表；`renderMobileCard` 未提供时按列自动生成摘要
 * - 分页 footer 用 `<Link>`，服务端分页完全靠 URL，不需要客户端回调
 */
export type DataTableColumn<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
  /** 移动卡片里作为该字段的标签，缺省用 `header`。 */
  mobileLabel?: string;
};

export type DataTableProps<T> = {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  renderMobileCard?: (row: T) => ReactNode;
  emptyState?: ReactNode;
  caption?: string;
  meta?: PageMeta;
  pageHref?: (page: number) => string;
};

function PaginationFooter({
  meta,
  pageHref,
}: {
  meta: PageMeta;
  pageHref?: (page: number) => string;
}) {
  const hasPages = meta.totalPages > 0;
  const previous = meta.page - 1;
  const next = meta.page + 1;

  return (
    <div className="border-border text-ink-muted mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
      <span>
        共 {meta.total} 条
        {hasPages ? ` · 第 ${meta.page} / ${meta.totalPages} 页` : ""}
      </span>
      {pageHref === undefined || !hasPages ? null : (
        <div className="flex gap-2">
          {meta.page > 1 ? (
            <Link
              href={pageHref(previous)}
              className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3"
            >
              上一页
            </Link>
          ) : (
            <span aria-disabled="true" className="border-border text-ink-subtle inline-flex min-h-11 items-center rounded-md border px-3 opacity-50">
              上一页
            </span>
          )}
          {meta.page < meta.totalPages ? (
            <Link
              href={pageHref(next)}
              className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3"
            >
              下一页
            </Link>
          ) : (
            <span aria-disabled="true" className="border-border text-ink-subtle inline-flex min-h-11 items-center rounded-md border px-3 opacity-50">
              下一页
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  renderMobileCard,
  emptyState,
  caption,
  meta,
  pageHref,
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return <>{emptyState ?? <EmptyState title="暂无数据" />}</>;
  }

  return (
    <div>
      <div className="hidden w-full overflow-x-auto md:block">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          {caption === undefined ? null : <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-border border-b">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cx("text-ink-subtle px-3 py-2 font-medium", column.className)}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-border/60 border-b last:border-0">
                {columns.map((column) => (
                  <td key={column.key} className={cx("px-3 py-3 align-top", column.className)}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 md:hidden">
        {rows.map((row) => (
          <li key={rowKey(row)} className="border-border bg-surface rounded-lg border p-4">
            {renderMobileCard === undefined ? (
              <div className="space-y-2">
                {columns.map((column, index) => (
                  <div key={column.key} className="flex min-w-0 items-start justify-between gap-3 text-sm">
                    <span className="text-ink-subtle shrink-0 text-xs">
                      {column.mobileLabel ?? column.header}
                    </span>
                    <span className={cx("text-ink min-w-0 text-right break-words", index === 0 ? "font-medium" : "")}>
                      {column.render(row)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              renderMobileCard(row)
            )}
          </li>
        ))}
      </ul>

      {meta === undefined ? null : <PaginationFooter meta={meta} pageHref={pageHref} />}
    </div>
  );
}
