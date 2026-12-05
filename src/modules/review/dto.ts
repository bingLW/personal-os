import { z } from "zod";
import { addLocalDays } from "@/lib/dates";
import { parseJsonText } from "@/lib/schemas/common";
import { WEEK_LENGTH_DAYS } from "./rules/week";

/**
 * 复盘 DTO（phase2-design.md §3.4 / T31）。
 *
 * 两条硬约束：
 * 1. **事实统计只数数**（§4.2 第 5 条）：DTO 里没有评分、完成率、健康度这类派生结论，
 *    也没有任何"评价"字段。页面要把「事实统计」与「我的记录」分开显示，靠的就是这个边界。
 * 2. 周复盘的 `factsJson` 是**快照**：入库时由服务端重算写入，读取时用 `parseJsonText`
 *    校验后解析（不裸 `JSON.parse`）。解析失败返回 `null`，页面退化成"没有快照"，
 *    不会因为一行坏 JSON 整页 500。
 */

// ---------------------------------------------------------------------------
// 事实统计
// ---------------------------------------------------------------------------

/**
 * 日事实统计。字段名就是"数数"的直译，单位写在名字里（`*Minutes`）。
 *
 * 口径说明（服务端 `dailyReviewService.facts` 与这里一一对应）：
 * - `completedTasks` / `createdTasks`：`completedAt` / `createdAt` 落在**该日 UTC 半开区间**内的条数；
 * - `overdueTasks`：**到该日结束时**仍未完成（非 DONE / CANCELLED、未归档）、且截止时刻已过的条数。
 *   当天还没到 23:59 时，"已过"只算到**当前时刻**——晚上 11 点才到期的任务，上午不算逾期；
 * - `workoutMinutes` / `studyMinutes`：`durationMinutes` 求和（不是平均，也不是估算）。
 */
export type DailyFactsDto = {
  /** YYYY-MM-DD（owner 时区）。 */
  localDate: string;
  timeZone: string;
  completedTasks: number;
  createdTasks: number;
  overdueTasks: number;
  workLogs: number;
  workoutCount: number;
  workoutMinutes: number;
  studyMinutes: number;
  captures: number;
};

/** 周事实统计。与日版同构，另加里程碑与 RAID 的进出量。 */
export type WeeklyFactsDto = {
  weekStartLocalDate: string;
  weekEndLocalDate: string;
  timeZone: string;
  completedTasks: number;
  overdueTasks: number;
  /** 该周内 `completedAt` 落点的里程碑数（达成即写 `completedAt`）。 */
  milestonesAchieved: number;
  /** 该周内 `identifiedAt` 落点的新增 RAID 条数。 */
  raidOpened: number;
  /** 该周内 `closedAt` 落点的关闭 RAID 条数。 */
  raidClosed: number;
  workLogs: number;
  workoutCount: number;
  workoutMinutes: number;
  studyMinutes: number;
};

/**
 * 入库快照的校验 schema。
 *
 * `factsJson` 是 `String` 列，理论上可能被手工改坏；读取时用它挡一道，
 * 缺字段 / 类型不对就当"没有快照"，而不是把 `undefined` 渲染到页面上。
 * 用 `.strip()` 默认行为（非 `.strict()`）：未来加字段时旧快照仍可读。
 */
export const weeklyFactsSnapshotSchema = z.object({
  weekStartLocalDate: z.string(),
  weekEndLocalDate: z.string(),
  timeZone: z.string(),
  completedTasks: z.number().int().nonnegative(),
  overdueTasks: z.number().int().nonnegative(),
  milestonesAchieved: z.number().int().nonnegative(),
  raidOpened: z.number().int().nonnegative(),
  raidClosed: z.number().int().nonnegative(),
  workLogs: z.number().int().nonnegative(),
  workoutCount: z.number().int().nonnegative(),
  workoutMinutes: z.number().int().nonnegative(),
  studyMinutes: z.number().int().nonnegative(),
});

// ---------------------------------------------------------------------------
// 复盘记录
// ---------------------------------------------------------------------------

export type DailyReviewSource = {
  id: string;
  localDate: string;
  timezone: string;
  highlights: string | null;
  unfinished: string | null;
  reasons: string | null;
  personalNote: string | null;
  aiDraft: string | null;
  finalText: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type WeeklyReviewSource = {
  id: string;
  weekStartLocalDate: string;
  timezone: string;
  factsJson: string;
  aiDraft: string | null;
  finalText: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DailyReviewDto = {
  id: string;
  localDate: string;
  timezone: string;
  highlights: string | null;
  unfinished: string | null;
  reasons: string | null;
  personalNote: string | null;
  /** 本期不生成 AI 草稿，恒为 `null`；与 `finalText` 分离。 */
  aiDraft: string | null;
  finalText: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WeeklyReviewDto = {
  id: string;
  weekStartLocalDate: string;
  /** 周首日 + 6 天，方便页面直接显示区间。 */
  weekEndLocalDate: string;
  timezone: string;
  /** 原始快照文本（审计/排障用，页面请用 `facts`）。 */
  factsJson: string;
  /** 快照解析结果；`null` 表示这一行的 `factsJson` 不可用。 */
  facts: WeeklyFactsDto | null;
  aiDraft: string | null;
  finalText: string | null;
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// 映射
// ---------------------------------------------------------------------------

export function toDailyReviewDto(source: DailyReviewSource): DailyReviewDto {
  return {
    id: source.id,
    localDate: source.localDate,
    timezone: source.timezone,
    highlights: source.highlights,
    unfinished: source.unfinished,
    reasons: source.reasons,
    personalNote: source.personalNote,
    aiDraft: source.aiDraft,
    finalText: source.finalText,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

/**
 * 周复盘映射。`weekEndLocalDate` 由 `facts` 快照给（快照里存了算好的区间），
 * 快照不可用时退回"首日 + 6 天"的纯日期算术，不引入 timeZone 依赖。
 */
export function toWeeklyReviewDto(source: WeeklyReviewSource): WeeklyReviewDto {
  const facts = parseJsonText<WeeklyFactsDto>(source.factsJson, weeklyFactsSnapshotSchema);

  return {
    id: source.id,
    weekStartLocalDate: source.weekStartLocalDate,
    weekEndLocalDate: facts?.weekEndLocalDate ?? addLocalDays(source.weekStartLocalDate, WEEK_LENGTH_DAYS - 1),
    timezone: source.timezone,
    factsJson: source.factsJson,
    facts,
    aiDraft: source.aiDraft,
    finalText: source.finalText,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

/** `YYYY-MM-DD` + 6 天（纯字符串 → UTC 零点算术，不走本机时区）。 */
