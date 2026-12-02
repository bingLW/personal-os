import { z } from "zod";
import { isValidTimeZone } from "@/lib/dates/local-date";

/**
 * 跨模块共享的 Zod 片段（phase0-design.md §11.9）。
 * 模块专属 schema 放 `src/modules/<domain>/schemas.ts`。
 */

/** 邮箱：先 trim + 小写归一，再校验。 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

/** 密码：12–128 字符（策略细节由 `assertPasswordPolicy` 在服务层保证）。 */
export const passwordSchema = z.string().min(12).max(128);

/** IANA 时区字符串。合法性由 `Intl.DateTimeFormat` 实际探测（不维护白名单）。 */
export { isValidTimeZone };

export const timezoneSchema = z
  .string()
  .refine((value) => isValidTimeZone(value), "无效的 IANA 时区");

/** 主题取值（SQLite 无 enum，应用层约束）。 */
export const THEMES = ["system", "light", "dark"] as const;
export const themeSchema = z.enum(THEMES);

/** 周起始日：0 = 周日 … 6 = 周六。 */
export const weekStartsOnSchema = z.number().int().min(0).max(6);

/** 语言标签（BCP 47 的简化校验，足够 Phase 0 使用）。 */
export const localeSchema = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "无效的语言标签");

/** YYYY-MM-DD 本地日期字符串。 */
export const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式必须为 YYYY-MM-DD");

/** JSON 文本字段解析辅助：解析失败一律返回 null，禁止裸 `JSON.parse`。 */
export function parseJsonText<T>(text: string | null, schema: z.ZodType<T>): T | null {
  if (text === null) {
    return null;
  }
  try {
    const raw: unknown = JSON.parse(text);
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
