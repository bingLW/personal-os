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
 * 3. 周复盘的 `factsJson` 允许客户端传，但**只是对照用**：
 *    服务端一律重算后写入（§8 D4），伪造数字不入库。
 */

// ---------------------------------------------------------------------------
// 文本长度上限
// ---------------------------------------------------------------------------

/** 日复盘单个文本框上限。四个框都是"随手写"的量级，4000 足够。 */
export const DAILY_REVIEW_TEXT_MAX = 4000;
/** 周复盘正文上限：一周的总结比一天长。 */
export const WEEKLY_REVIEW_TEXT_MAX = 8000;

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

// ---------------------------------------------------------------------------
// 周复盘
// ---------------------------------------------------------------------------

export const saveWeeklyReviewSchema = z
  .object({
    /** 按 owner `weekStartsOn` 算出的周首日。非周首日 → 400。 */
    weekStartLocalDate: localDateSchema,
    finalText: optionalText(WEEKLY_REVIEW_TEXT_MAX, "周复盘正文"),
    /**
     * 客户端算出来的事实统计，**只用于对照**。
     * 类型故意放宽成 `unknown`：形状不对也不该 400 —— 它本来就不被采信，
     * 服务端会用数据库重算一遍覆盖掉。
     */
    factsJson: z.unknown().optional(),
  })
  .strict();
export type SaveWeeklyReviewInput = z.infer<typeof saveWeeklyReviewSchema>;

/** `GET /api/reviews/weekly?weekStartLocalDate=`：缺省 → 本周首日。 */
export const weeklyReviewQuerySchema = z
  .object({ weekStartLocalDate: localDateSchema.optional() })
  .strict();
export type WeeklyReviewQuery = z.infer<typeof weeklyReviewQuerySchema>;
