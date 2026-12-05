/**
 * 复盘 DTO（phase2-design.md §3.4 / T31）。
 *
 * 一条硬约束：**事实统计只数数**（§4.2 第 5 条）。DTO 里没有评分、完成率、健康度
 * 这类派生结论，也没有任何"评价"字段。页面要把「事实统计」与「我的记录」分开显示，
 * 靠的就是这个边界。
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
