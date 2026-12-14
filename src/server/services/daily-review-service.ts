import "server-only";
import { localDayRange, toLocalDate } from "@/lib/dates";
import { toDailyReviewDto, type DailyFactsDto, type DailyReviewDto } from "@/modules/review/dto";
import type { SaveDailyReviewInput } from "@/modules/review/schemas";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * 日复盘服务（phase2-design.md §3.4 / T31）。
 *
 * 四条硬约束：
 * 1. **`facts` 只数数**：不返回评分、完成率、健康度，也不返回任何评价性文案（§4.2 第 5 条）；
 * 2. **"当日"只由 owner 时区决定**：`localDayRange(localDate, ctx.timeZone)` 的半开区间
 *    `[当日 00:00, 次日 00:00)`，禁止 `getHours()` / `toISOString().slice(0,10)`；
 * 3. **文本三态**：`undefined` = 不改、`""` = 主动清空（落 `null`）、其它 = 覆盖；
 * 4. **审计与写入同一个事务**：`tx.auditEvent.create` 写在 `$transaction` 里，
 *    `beforeJson` / `afterJson` 只记 `{ localDate }`，**不记整段文本**
 *    （`audit_event` 不是第二个正文表）。
 *
 * `aiDraft` 全程不被写：本期不生成 AI 草稿，`finalText` 也只由用户写。
 */

/** 终态任务：不计入逾期。 */
const TASK_CLOSED_STATUSES = ["DONE", "CANCELLED"] as const;

/** 文本字段的三态解析结果。 */
type TextPatch = { set: false } | { set: true; value: string | null };

/**
 * `undefined` = 不改（`set: false`）；全空白 = 主动清空（`null`）；其它原样保留。
 *
 * 只把**全空白**当清空，不做 `trim()` 后入库：用户写的前后空格是他自己的排版。
 */
function resolveText(value: string | undefined): TextPatch {
  if (value === undefined) {
    return { set: false };
  }
  return { set: true, value: value.trim() === "" ? null : value };
}

type DailyTextData = {
  highlights?: string | null;
  unfinished?: string | null;
  reasons?: string | null;
  personalNote?: string | null;
};

/** 把四个文本框拼成 Prisma 的 `data`（未给出的字段整个不出现 = 不改）。 */
function buildTextData(input: SaveDailyReviewInput): DailyTextData {
  const data: DailyTextData = {};
  const highlights = resolveText(input.highlights);
  const unfinished = resolveText(input.unfinished);
  const reasons = resolveText(input.reasons);
  const personalNote = resolveText(input.personalNote);

  if (highlights.set) data.highlights = highlights.value;
  if (unfinished.set) data.unfinished = unfinished.value;
  if (reasons.set) data.reasons = reasons.value;
  if (personalNote.set) data.personalNote = personalNote.value;

  return data;
}

export const dailyReviewService = {
  /** owner 时区下的"今天"（`YYYY-MM-DD`）。查询参数缺省时用它，不让浏览器决定日期。 */
  todayLocalDate(ctx: ServiceContext = createServiceContext()): string {
    return toLocalDate(ctx.now, ctx.timeZone);
  },

  /** 取某天的复盘；不存在返回 `null`（页面显示空表单 + 事实摘要）。 */
  async get(
    localDate: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<DailyReviewDto | null> {
    const row = await ctx.prisma.dailyReview.findUnique({ where: { localDate } });
    return row === null ? null : toDailyReviewDto(row);
  },

  /**
   * 只读分页列表（MCP Phase D / D5 裁定补齐）。
   *
   * - `from`/`to` 是 `YYYY-MM-DD` **闭区间**（localDate 字符串比较，不走时区换算
   *   ——daily_review.localDate 本来就是 owner 时区下的日期字符串）；
   * - 排序 `localDate desc`（确定性，id 次序兜底）；
   * - 只做查询，不改任何既有方法行为。
   */
  async list(
    input: {
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    },
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ items: DailyReviewDto[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }> {
    const page = Math.max(1, Math.floor(input.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 25)));
    const where = {
      ...(input.from === undefined && input.to === undefined
        ? {}
        : {
            localDate: {
              ...(input.from === undefined ? {} : { gte: input.from }),
              ...(input.to === undefined ? {} : { lte: input.to }),
            },
          }),
    };
    const [rows, total] = await Promise.all([
      ctx.prisma.dailyReview.findMany({
        where,
        orderBy: [{ localDate: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      ctx.prisma.dailyReview.count({ where }),
    ]);
    return {
      items: rows.map((row) => toDailyReviewDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  },

  /**
   * 事实统计（只数数）。
   *
   * 逾期口径：**到该日结束时**仍未完成、且截止时刻已过。当日还没结束时
   * 截止线只算到 `ctx.now` —— 否则"今天 23:00 到期"的任务在上午就会被算成逾期，
   * 页面一打开就是红的，用户会学会忽略这个数字。
   */
  async facts(
    localDate: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<DailyFactsDto> {
    const day = localDayRange(localDate, ctx.timeZone);
    const cutoffMs = Math.min(ctx.now.getTime(), day.endUtcExclusive.getTime());
    // 未来日期：截止线落在当日之前 → 这一天"还没有东西逾期"，直接 0（不查库）。
    const overdueApplies = cutoffMs > day.startUtc.getTime();
    const cutoff = new Date(cutoffMs);

    const [completedTasks, createdTasks, overdueTasks, workLogs, workout, studyMinutes, captures] =
      await Promise.all([
        ctx.prisma.task.count({
          where: { completedAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
        }),
        ctx.prisma.task.count({
          where: { createdAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
        }),
        overdueApplies
          ? ctx.prisma.task.count({
              where: {
                archivedAt: null,
                status: { notIn: [...TASK_CLOSED_STATUSES] },
                dueAt: { lt: cutoff },
              },
            })
          : Promise.resolve(0),
        ctx.prisma.workLog.count({
          where: { occurredAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
        }),
        ctx.prisma.workoutSession.aggregate({
          where: { occurredAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
          _count: { _all: true },
          _sum: { durationMinutes: true },
        }),
        ctx.prisma.studySession.aggregate({
          where: { occurredAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
          _sum: { durationMinutes: true },
        }),
        ctx.prisma.quickCapture.count({
          where: { occurredAt: { gte: day.startUtc, lt: day.endUtcExclusive } },
        }),
      ]);

    return {
      localDate,
      timeZone: ctx.timeZone,
      completedTasks,
      createdTasks,
      overdueTasks,
      workLogs,
      workoutCount: workout._count._all,
      workoutMinutes: workout._sum.durationMinutes ?? 0,
      studyMinutes: studyMinutes._sum.durationMinutes ?? 0,
      captures,
    };
  },

  /**
   * 按 `localDate` upsert（同日多次保存仍只有 1 行），并写 `DAILY_REVIEW_SAVED`。
   *
   * 审计首次 `beforeJson` 缺省（表示"之前没有这一行"），之后记 `{ localDate }`；
   * `afterJson` 恒为 `{ localDate }` —— 整段文本不进审计表。
   */
  async upsert(
    input: SaveDailyReviewInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<DailyReviewDto> {
    const textData = buildTextData(input);

    const saved = await ctx.prisma.$transaction(async (tx) => {
      const previous = await tx.dailyReview.findUnique({
        where: { localDate: input.localDate },
        select: { id: true },
      });

      const row = await tx.dailyReview.upsert({
        where: { localDate: input.localDate },
        create: { localDate: input.localDate, timezone: ctx.timeZone, ...textData },
        update: { timezone: ctx.timeZone, ...textData },
      });

      await tx.auditEvent.create({
        data: {
          action: "DAILY_REVIEW_SAVED",
          entityType: "DailyReview",
          entityId: row.id,
          actor: ctx.actor,
          ...(previous === null
            ? {}
            : { beforeJson: JSON.stringify({ localDate: input.localDate }) }),
          afterJson: JSON.stringify({ localDate: input.localDate }),
        },
      });

      return row;
    });

    return toDailyReviewDto(saved);
  },
};

export type { DailyFactsDto, DailyReviewDto };
