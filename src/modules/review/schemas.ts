import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";

/**
 * 复盘请求 schema（phase2-design.md §3.4 / T31）。
 *
 * 三条约定：
 * 1. **文本字段的三态语义**（日复盘）：`undefined` = 不改（保留原值）、
 *    `""`（或全空白）= 主动清空（落库为 `null`）、其它 = 覆盖。
 *    这一条决定了 `PUT` 是"局部更新"而不是"整段覆盖"，
 *    否则用户只改一个框会把其它三个框清空。
 * 2. `aiDraft` **不在任何输入 schema 里**：本期不生成 AI 草稿，
 *    该列永远为 `null`（`finalText` 是用户写的，两者不混）。
 * 3. 所有对象 `.strict()`：未知字段直接 400，不做"猜测纠正"。
 */

// ---------------------------------------------------------------------------
// 文本长度上限
// ---------------------------------------------------------------------------

/** 日复盘单个文本框上限。四个框都是"随手写"的量级，4000 足够。 */
export const DAILY_REVIEW_TEXT_MAX = 4000;

const optionalText = (max: number, label: string) =>
  z.string().max(max, `${label}最多 ${max} 字`).optional();

// ---------------------------------------------------------------------------
// 日复盘
// ---------------------------------------------------------------------------

/**
 * 日复盘四个文本框（`finalText` 不在这里：它是"整理后的成稿"，
 * 由用户在本期之外的入口写，`upsert` 不碰它）。
 */
export const saveDailyReviewSchema = z
  .object({
    /** 用户时区下的日期。唯一键。 */
    localDate: localDateSchema,
    highlights: optionalText(DAILY_REVIEW_TEXT_MAX, "今日亮点"),
    unfinished: optionalText(DAILY_REVIEW_TEXT_MAX, "未完成的事"),
    reasons: optionalText(DAILY_REVIEW_TEXT_MAX, "原因"),
    personalNote: optionalText(DAILY_REVIEW_TEXT_MAX, "个人随记"),
  })
  .strict();
export type SaveDailyReviewInput = z.infer<typeof saveDailyReviewSchema>;

/**
 * `GET /api/reviews/daily?localDate=` 的查询。
 *
 * `localDate` 缺省 → 用 owner 时区的"今天"（服务端算，不让浏览器决定日期）。
 */
export const dailyReviewQuerySchema = z
  .object({ localDate: localDateSchema.optional() })
  .strict();
export type DailyReviewQuery = z.infer<typeof dailyReviewQuerySchema>;
