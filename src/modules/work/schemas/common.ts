import { z } from "zod";
import { paginationFields, paginationSchema } from "@/lib/pagination";
import { localDateRangeIsOrdered, localDateSchema } from "@/lib/schemas/common";

/** 共享 Zod 片段（phase1-design.md §1.1 `schemas/common.ts`）。 */

export const idSchema = z.string().min(1, "id 不能为空");
export const idParamSchema = z.object({ id: idSchema }).strict();

export { paginationFields, paginationSchema, localDateRangeIsOrdered, localDateSchema };

/**
 * ISO 8601 **带时区**的时刻。
 *
 * 只接受 `Z` 或 `±HH:MM` 偏移；`2026-12-01T10:00:00`（裸时间）会被拒绝，
 * 否则浏览器会按本机时区解释，服务端与客户端可能差 8 小时。
 */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const isoDateTimeSchema = z
  .string()
  .regex(ISO_WITH_OFFSET, "时间必须带时区（如 2026-12-01T10:00:00+08:00）")
  .transform((value) => new Date(value))
  .refine((value) => !Number.isNaN(value.getTime()), "无效的时间");

/** 日期范围片段：只有两个可选日期，`.strict()` 由各领域 schema 自己包。 */
export const localDateRangeFields = {
  fromLocalDate: localDateSchema.optional(),
  toLocalDate: localDateSchema.optional(),
};

/** 把 URLSearchParams 安全转成普通对象（重复键取最后一个）。 */
export function searchParamsToObject(params: URLSearchParams): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    result[key] = value;
  }
  return result;
}
