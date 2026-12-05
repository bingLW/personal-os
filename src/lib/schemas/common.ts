import { z } from "zod";
import { isValidLocalDate, isValidTimeZone } from "@/lib/dates/local-date";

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

/** 可用年份下界：4 位年份小于 1000 的「日期」在这个应用里只可能是打错。 */
export const MIN_LOCAL_DATE_YEAR = 1000;

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_PATTERN = /^\d{4}/;

/**
 * 「可用」的本地日期 = 真的是日历上的一天 **且** 年份在 1000–9999。
 *
 * 为什么年份下界要单独管：
 * - `Date.UTC(0, 0, 1)`…`Date.UTC(99, …)` 会把 0–99 年**重映射成 1900–1999**，
 *   所以 `isValidLocalDate` 的往返比对已经挡住了 `0000-01-01` / `0012-12-04`；
 * - 但 **100–999 不会被重映射**，`0999-12-31` 能原样往返通过。而这套系统里
 *   `0026-12-04` 这种值只可能来自打错年份（少敲一位），放进去就是一个
 *   "看起来是合法日期、实际是另一个世纪"的静默错误——正好是本轮要根治的那类问题。
 *
 * 顺序判定守卫也必须用同一把尺子：否则 `from=0999-01-01&to=0001-01-01` 会先被
 * 各自的字段校验拒掉，又因为守卫认为"两端都是真日期"再多报一条「结束日期不能早于开始日期」。
 */
export function isUsableLocalDate(value: string): boolean {
  if (!isValidLocalDate(value)) {
    return false;
  }
  const yearText = YEAR_PATTERN.exec(value)?.[0];
  return yearText !== undefined && Number(yearText) >= MIN_LOCAL_DATE_YEAR;
}

/**
 * `YYYY-MM-DD` 本地日期字符串。**两道校验故意分开**：
 *
 * 1. 格式：`2026-1-1`、`2026/12/01`、`2026-12-01T00:00:00Z` 一律拒；
 * 2. 日历有效性 + 年份范围：`2026-02-30`、`2025-02-29`、`2026-13-01` 格式对但日子不存在，
 *    `0999-12-31` 日子存在但年份不可用（见 `isUsableLocalDate`）。
 *
 * 第 2 条的 refine 在**格式本身非法时必须返回 `true`**：zod 的 `.refine` 是在
 * `.regex` 之后独立跑的，若不短路，`2026-1-1` 会同时收到「格式必须为 YYYY-MM-DD」
 * 与「日期不存在」两条错误——同一字段两条互相矛盾的话，用户不知道该改哪个。
 * 同理整个 schema **只保留一条**日历/年份 refine，把两种原因写进同一句话，
 * 而不是拆成两条 refine（拆开会让 `0000-01-01` 同时命中年份与日历两条）。
 */
export const localDateSchema = z
  .string()
  .regex(LOCAL_DATE_PATTERN, "日期格式必须为 YYYY-MM-DD")
  .refine(
    (value) => !LOCAL_DATE_PATTERN.test(value) || isUsableLocalDate(value),
    "日期不存在或年份超出范围（例如 2 月 30 日、0999-01-01）",
  );

/**
 * 日期区间的先后判定**守卫**。
 *
 * 只在两端都是"可用的日期"时才比较先后：
 * - 任一端缺省 → 本来就没有区间，通过；
 * - 任一端格式、日历或年份不可用 → 通过，把报错留给该字段自己的校验。
 *
 * 为什么必须先守一道：`?fromLocalDate=2026-02-30&toLocalDate=2026-01-01` 若直接比字符串，
 * 会同时报「日期不存在」和「结束日期不能早于开始日期」——后者是拿一个**不存在的日期**
 * 推出来的结论，两条错误分属两个字段却互相矛盾。
 *
 * 各领域 schema 直接 `.refine(localDateRangeIsOrdered, { path: ["toLocalDate"], ... })`，
 * 保证"先后"这件事全项目只有一份实现。
 */
export function localDateRangeIsOrdered(range: {
  fromLocalDate?: string | undefined;
  toLocalDate?: string | undefined;
}): boolean {
  const from = range.fromLocalDate;
  const to = range.toLocalDate;
  if (from === undefined || to === undefined) {
    return true;
  }
  // isUsableLocalDate 内部先测格式，格式错直接 false —— 所以这一行同时覆盖格式/日历/年份
  if (!isUsableLocalDate(from) || !isUsableLocalDate(to)) {
    return true;
  }
  return from <= to;
}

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
