import "server-only";
import { localWeekRange, toLocalDate, type WeekStartsOn } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import {
  toWeeklyReviewDto,
  type WeeklyFactsDto,
  type WeeklyReviewDto,
} from "@/modules/review/dto";
import {
  isWeekStart,
  normalizeWeekStartsOn,
  WEEKDAY_LABELS,
  weekStartLocalDate,
} from "@/modules/review/rules/week";
import type { SaveWeeklyReviewInput } from "@/modules/review/schemas";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * 周复盘服务（phase2-design.md §3.4 / §8 D3+D4 / T31）。
 *
 * 四条硬约束：
 * 1. **周键来自 owner 的 `weekStartsOn`**（`OwnerAccount.weekStartsOn`，0=周日 / 1=周一），
 *    不硬编码周一。与 Phase 1 任务视图 `view=week` 同源，避免两处周界不一致（§8 D3）。
 * 2. **`factsJson` 服务端重算后写入**（§8 D4）：客户端传的快照一律不采信，
 *    伪造数字进不了库。读取用 `parseJsonText` 校验（见 `dto.ts`）。
 * 3. **`facts` 只数数**，没有任何派生结论。
 * 4. **审计与写入同一个事务**，`beforeJson` / `afterJson` 只记 `{ weekStartLocalDate }`。
 *
 * `aiDraft` 全程不被写（本期不生成 AI 草稿）。
 */

/** 终态任务：不计入逾期。 */
const TASK_CLOSED_STATUSES = ["DONE", "CANCELLED"] as const;

/** 周复盘的调用选项：`weekStartsOn` 缺省按项目默认（周一）。 */
export type WeeklyReviewOptions = { weekStartsOn?: number };

type TextPatch = { set: false } | { set: true; value: string | null };

/** 与日复盘同一套三态语义：`undefined` 不改、全空白清空、其它覆盖。 */
function resolveText(value: string | undefined): TextPatch {
  if (value === undefined) {
    return { set: false };
  }
  return { set: true, value: value.trim() === "" ? null : value };
}

/**
 * 周键校验：`weekStartLocalDate` 必须正好是某周首日。
 *
 * 不静默"纠正"成所属周首日：那样客户端以为写进了 `2026-12-02`，实际落在 `2026-11-30`，
 * 下次按自己算的键来读就永远读不到——错得安静，比 400 难查得多。
 */
function assertWeekStart(weekStart: string, weekStartsOn: WeekStartsOn): void {
  if (isWeekStart(weekStart, weekStartsOn)) {
    return;
  }
  const expected = weekStartLocalDate(weekStart, weekStartsOn);
  const message = `${weekStart} 不是周起始日：按当前设置（每周从${WEEKDAY_LABELS[weekStartsOn]}开始），它属于 ${expected} 那一周`;
  throw AppError.validation(message, {
    field: "weekStartLocalDate",
    fieldErrors: { weekStartLocalDate: [message] },
  });
}

export const weeklyReviewService = {
  /** owner 时区下"本周"的周首日。查询参数缺省时用它。 */
  currentWeekStart(
    ctx: ServiceContext = createServiceContext(),
    options: WeeklyReviewOptions = {},
  ): string {
    const weekStartsOn = normalizeWeekStartsOn(options.weekStartsOn);
    return weekStartLocalDate(toLocalDate(ctx.now, ctx.timeZone), weekStartsOn);
  },

  /**
   * 事实统计（只数数）。
   *
   * 区间用 `localWeekRange`（与 `weekStartLocalDate` 同一套 `weekStartsOn` 口径），
   * 半开区间 `[周首日 00:00, 周首日+7 天 00:00)`。
   * 逾期口径同日复盘：到该周结束时仍未完成、且截止时刻已过；本周未结束时只算到 `ctx.now`。
   */
  async facts(
    weekStart: string,
    ctx: ServiceContext = createServiceContext(),
    options: WeeklyReviewOptions = {},
  ): Promise<WeeklyFactsDto> {
    const weekStartsOn = normalizeWeekStartsOn(options.weekStartsOn);
    assertWeekStart(weekStart, weekStartsOn);

    const range = localWeekRange(weekStart, ctx.timeZone, weekStartsOn);
    const { startUtc, endUtcExclusive } = range;
    const occurredInWeek = { gte: startUtc, lt: endUtcExclusive } as const;

    const cutoffMs = Math.min(ctx.now.getTime(), endUtcExclusive.getTime());
    // 未来的周：截止线落在周首日之前 → 这一周"还没有东西逾期"，直接 0（不查库）。
    const overdueApplies = cutoffMs > startUtc.getTime();
    const cutoff = new Date(cutoffMs);

    const [
      completedTasks,
      overdueTasks,
      milestonesAchieved,
      raidOpened,
      raidClosed,
      workLogs,
      workout,
      study,
    ] = await Promise.all([
      ctx.prisma.task.count({ where: { completedAt: occurredInWeek } }),
      overdueApplies
        ? ctx.prisma.task.count({
            where: {
              archivedAt: null,
              status: { notIn: [...TASK_CLOSED_STATUSES] },
              dueAt: { lt: cutoff },
            },
          })
        : Promise.resolve(0),
      ctx.prisma.milestone.count({ where: { completedAt: occurredInWeek } }),
      ctx.prisma.raidItem.count({ where: { identifiedAt: occurredInWeek } }),
      ctx.prisma.raidItem.count({ where: { closedAt: occurredInWeek } }),
      ctx.prisma.workLog.count({ where: { occurredAt: occurredInWeek } }),
      ctx.prisma.workoutSession.aggregate({
        where: { occurredAt: occurredInWeek },
        _count: { _all: true },
        _sum: { durationMinutes: true },
      }),
      ctx.prisma.studySession.aggregate({
        where: { occurredAt: occurredInWeek },
        _sum: { durationMinutes: true },
      }),
    ]);

    return {
      weekStartLocalDate: range.startLocalDate,
      weekEndLocalDate: range.endLocalDate,
      timeZone: ctx.timeZone,
      completedTasks,
      overdueTasks,
      milestonesAchieved,
      raidOpened,
      raidClosed,
      workLogs,
      workoutCount: workout._count._all,
      workoutMinutes: workout._sum.durationMinutes ?? 0,
      studyMinutes: study._sum.durationMinutes ?? 0,
    };
  },

  /**
   * 取某周的复盘；不存在返回 `null`。
   *
   * 读**不做**周首日校验：库里若已有一行非标准周键（历史数据 / 手工写入），
   * 按那个键读就应该能读到——校验只拦"写入"，不隐藏已存在的数据。
   */
  async get(
    weekStart: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WeeklyReviewDto | null> {
    const row = await ctx.prisma.weeklyReview.findUnique({
      where: { weekStartLocalDate: weekStart },
    });
    return row === null ? null : toWeeklyReviewDto(row);
  },

  /**
   * 只读分页列表（MCP Phase D / D5 裁定补齐）。
   *
   * - `from`/`to` 是周首日 `YYYY-MM-DD` **闭区间**（字符串比较）；
   * - 排序 `weekStartLocalDate desc`；只做查询，不改既有方法行为。
   */
  async list(
    input: {
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    },
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ items: WeeklyReviewDto[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }> {
    const page = Math.max(1, Math.floor(input.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 25)));
    const where = {
      ...(input.from === undefined && input.to === undefined
        ? {}
        : {
            weekStartLocalDate: {
              ...(input.from === undefined ? {} : { gte: input.from }),
              ...(input.to === undefined ? {} : { lte: input.to }),
            },
          }),
    };
    const [rows, total] = await Promise.all([
      ctx.prisma.weeklyReview.findMany({
        where,
        orderBy: [{ weekStartLocalDate: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      ctx.prisma.weeklyReview.count({ where }),
    ]);
    return {
      items: rows.map((row) => toWeeklyReviewDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  },

  /**
   * 保存周复盘：**先重算事实**，再把重算结果写进 `factsJson`。
   *
   * `input.factsJson` 只做对照，从头到尾不参与写库（§8 D4）。
   * 返回的 DTO 里 `facts` 是刚算出来的那份，页面可以直接渲染成表格。
   */
  async upsert(
    input: SaveWeeklyReviewInput,
    ctx: ServiceContext = createServiceContext(),
    options: WeeklyReviewOptions = {},
  ): Promise<WeeklyReviewDto> {
    // facts() 内部做周键校验，非法键在这里就 400，不会走到事务。
    const facts = await this.facts(input.weekStartLocalDate, ctx, options);
    const factsJson = JSON.stringify(facts);

    const finalText = resolveText(input.finalText);
    const textData = finalText.set ? { finalText: finalText.value } : {};

    const saved = await ctx.prisma.$transaction(async (tx) => {
      const previous = await tx.weeklyReview.findUnique({
        where: { weekStartLocalDate: input.weekStartLocalDate },
        select: { id: true },
      });

      const row = await tx.weeklyReview.upsert({
        where: { weekStartLocalDate: input.weekStartLocalDate },
        create: {
          weekStartLocalDate: input.weekStartLocalDate,
          timezone: ctx.timeZone,
          factsJson,
          ...textData,
        },
        update: { timezone: ctx.timeZone, factsJson, ...textData },
      });

      await tx.auditEvent.create({
        data: {
          action: "WEEKLY_REVIEW_SAVED",
          entityType: "WeeklyReview",
          entityId: row.id,
          actor: ctx.actor,
          ...(previous === null
            ? {}
            : { beforeJson: JSON.stringify({ weekStartLocalDate: input.weekStartLocalDate }) }),
          afterJson: JSON.stringify({ weekStartLocalDate: input.weekStartLocalDate }),
        },
      });

      return row;
    });

    return toWeeklyReviewDto(saved);
  },
};

export type { WeeklyFactsDto, WeeklyReviewDto };
