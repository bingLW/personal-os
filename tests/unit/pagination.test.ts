import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildPageMeta,
  pageOffset,
  paginationSchema,
} from "@/lib/pagination";
import { listProjectsQuerySchema } from "@/modules/work/schemas/project";

/** Phase 1 T12 单测：分页 schema 与 meta（phase1-design.md §8.1）。 */
describe("paginationSchema", () => {
  it("缺省值：page=1、pageSize=20", () => {
    expect(paginationSchema.parse({})).toEqual({
      page: DEFAULT_PAGE,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  });

  it("URLSearchParams 的字符串能 coerce 成数字", () => {
    expect(paginationSchema.parse({ page: "3", pageSize: "50" })).toEqual({
      page: 3,
      pageSize: 50,
    });
  });

  it("pageSize=101 被拒绝（上限 100）", () => {
    expect(paginationSchema.safeParse({ pageSize: "101" }).success).toBe(false);
  });

  it("page=0 / pageSize=0 被拒绝", () => {
    expect(paginationSchema.safeParse({ page: "0" }).success).toBe(false);
    expect(paginationSchema.safeParse({ pageSize: "0" }).success).toBe(false);
  });

  it("非数字字符串被拒绝", () => {
    expect(paginationSchema.safeParse({ page: "abc" }).success).toBe(false);
  });

  it("未知参数被拒绝（strict），不会静默退化成全量", () => {
    expect(paginationSchema.safeParse({ page: "1", pagesize: "50" }).success).toBe(false);
    expect(
      listProjectsQuerySchema.safeParse({ statusTypo: "ON_TRACK" }).success,
    ).toBe(false);
  });

  it("includeArchived=false 不会被 coerce.boolean() 误判成 true", () => {
    expect(listProjectsQuerySchema.parse({}).includeArchived).toBe(false);
    expect(listProjectsQuerySchema.parse({ includeArchived: "false" }).includeArchived).toBe(false);
    expect(listProjectsQuerySchema.parse({ includeArchived: "true" }).includeArchived).toBe(true);
  });
});

describe("buildPageMeta", () => {
  it("total=0 时 totalPages=0（不是 1）", () => {
    expect(buildPageMeta(0, 1, 20)).toEqual({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  });

  it("totalPages 向上取整", () => {
    expect(buildPageMeta(21, 1, 20)).toEqual({ page: 1, pageSize: 20, total: 21, totalPages: 2 });
    expect(buildPageMeta(100, 1, MAX_PAGE_SIZE)).toEqual({
      page: 1,
      pageSize: 100,
      total: 100,
      totalPages: 1,
    });
  });

  it("page 超出总页数时仍原样回显，由 items=[] 表达越界", () => {
    expect(buildPageMeta(3, 9, 20).page).toBe(9);
  });
});

describe("pageOffset", () => {
  it("第一页偏移 0，第二页偏移 pageSize", () => {
    expect(pageOffset(1, 20)).toBe(0);
    expect(pageOffset(2, 20)).toBe(20);
    expect(pageOffset(4, 30)).toBe(90);
  });
});
