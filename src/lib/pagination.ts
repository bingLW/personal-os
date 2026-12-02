import { z } from "zod";

/**
 * 全项目统一的分页约定（phase1-design.md §2.1）。
 *
 * - `page` 从 1 起，`pageSize` 默认 20、上限 100
 * - query 一律 `z.coerce`，因为 URLSearchParams 只能给出字符串
 * - `paginationFields` 是可展开的**形状对象**，各领域 schema 用 `z.object({...}).strict()`
 *   包住它，确保未知查询参数直接 400，而不是静默返回全量
 */
export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** 供各领域 `z.object(...).strict()` 展开的分页字段。 */
export const paginationFields = {
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGE),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
};

/** 独立使用的分页 schema（单测与通用入口）。 */
export const paginationSchema = z.object(paginationFields).strict();

export type PaginationQuery = z.infer<typeof paginationSchema>;

/** 响应 `meta` 的形状。 */
export type PageMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

/** 服务层分页返回：数据 + 元信息，Route Handler 拆成 `{ data, meta }`。 */
export type Paginated<T> = {
  items: T[];
  meta: PageMeta;
};

/** `totalPages` 向上取整；空列表返回 0 页（不是 1 页）。 */
export function buildPageMeta(total: number, page: number, pageSize: number): PageMeta {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : DEFAULT_PAGE;
  const safePageSize =
    Number.isFinite(pageSize) && pageSize >= 1 && pageSize <= MAX_PAGE_SIZE
      ? Math.floor(pageSize)
      : DEFAULT_PAGE_SIZE;

  return {
    page: safePage,
    pageSize: safePageSize,
    total: safeTotal,
    totalPages: Math.ceil(safeTotal / safePageSize),
  };
}

/** Prisma `skip` 偏移；越界时自然返回空数组。 */
export function pageOffset(page: number, pageSize: number): number {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : DEFAULT_PAGE;
  const safePageSize =
    Number.isFinite(pageSize) && pageSize >= 1 && pageSize <= MAX_PAGE_SIZE
      ? Math.floor(pageSize)
      : DEFAULT_PAGE_SIZE;
  return (safePage - 1) * safePageSize;
}

/** 把已经查好的一页数据包装成 `Paginated`。 */
export function paginate<T>(items: T[], total: number, query: PaginationQuery): Paginated<T> {
  return {
    items,
    meta: buildPageMeta(total, query.page, query.pageSize),
  };
}
