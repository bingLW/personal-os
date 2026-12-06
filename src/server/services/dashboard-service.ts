import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { addLocalDays, localDayRange, toLocalDate } from "@/lib/dates";
import type { MilestoneDto } from "@/modules/work/dto/milestone";
import { toMilestoneDto } from "@/modules/work/dto/milestone";
import type { RaidItemDto } from "@/modules/work/dto/raid";
import { toRaidItemDto } from "@/modules/work/dto/raid";
import type { TaskDto } from "@/modules/work/dto/task";
import { toTaskDto } from "@/modules/work/dto/task";
import type { WorkLogDto } from "@/modules/work/dto/work-log";
import { toWorkLogDto } from "@/modules/work/dto/work-log";
import {
  HIGH_RISK_SCORE_PAIRS,
  RAID_ATTENTION_MIN_OVERRIDE,
  RAID_CLOSED_STATUSES,
} from "@/modules/work/rules/raid-attention";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * 今日总览（phase1-design.md §3.7 / T23）。
 *
 * 三条硬约束：
 * 1. **只返回真实数据**：没有任何评分、健康度、完成率、进度字段——空库时数组全空、`counts` 全 0；
 * 2. **日期只由 owner 时区算**：`toLocalDate` / `localDayRange` / `addLocalDays`，不碰本机时区；
 * 3. **不拉全量历史**：每个分区最多 10 条，`counts` 用独立 `count()` 保证准确。
 *
 * 查询预算（本轮实测 8 条语句 / 5 类数据）：
 * - 今日任务：findMany(take 10) + count
 * - 逾期任务：findMany(take 10) + count
 * - 近期里程碑：findMany(take 10)
 * - 需关注 RAID：findMany(take 10) + count
 * - 最近工作日志：findMany(take 10)
 * 全部并发发出（`Promise.all`），没有 N+1、没有 include 深层关联。
 */

const LIST_LIMIT = 10;
const UPCOMING_MILESTONE_DAYS = 14;

/** 终态任务：不进入今日/逾期分区。 */
const TASK_CLOSED_STATUSES = ["DONE", "CANCELLED"] as const;

/** 终态里程碑：不进入近期里程碑。 */
const MILESTONE_CLOSED_STATUSES = ["ACHIEVED", "CANCELLED"] as const;

export type TodayDashboardCounts = {
  todayTasks: number;
  overdueTasks: number;
  attentionRaid: number;
};

export type TodayWorkoutDto = {
  id: string;
  workoutType: string;
  durationMinutes: number | null;
};

export type TodayStudyDto = {
  id: string;
  durationMinutes: number;
  goalTitle: string | null;
};

/** 首页「今日健身与学习」：只汇总今天发生的真实记录（Phase 2.1 / A08，关闭 E3）。 */
export type TodayPersonalDto = {
  workouts: TodayWorkoutDto[];
  workoutMinutes: number;
  studySessions: TodayStudyDto[];
  studyMinutes: number;
};

export type TodayDashboardDto = {
  /** YYYY-MM-DD（owner 时区）。 */
  localDate: string;
  timeZone: string;
  todayTasks: TaskDto[];
  overdueTasks: TaskDto[];
  upcomingMilestones: MilestoneDto[];
  attentionRaid: RaidItemDto[];
  recentWorkLogs: WorkLogDto[];
  personalToday: TodayPersonalDto;
  counts: TodayDashboardCounts;
};

/**
 * 显式列举字段（与 DTO 白名单一一对应）。
 * 新增模型字段时要同时改这里与 DTO/select 常量，避免把整行原样透出。
 */
const TASK_SELECT = {
  id: true,
  projectId: true,
  parentTaskId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  assigneeLabel: true,
  plannedStartAt: true,
  dueAt: true,
  completedAt: true,
  estimateMinutes: true,
  actualMinutes: true,
  tagsJson: true,
  sourceCaptureId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.TaskSelect;

const MILESTONE_SELECT = {
  id: true,
  projectId: true,
  name: true,
  description: true,
  plannedAt: true,
  forecastAt: true,
  completedAt: true,
  status: true,
  acceptanceCriteria: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.MilestoneSelect;

const RAID_SELECT = {
  id: true,
  projectId: true,
  type: true,
  title: true,
  description: true,
  severity: true,
  likelihood: true,
  riskScoreOverride: true,
  ownerLabel: true,
  status: true,
  identifiedAt: true,
  targetResolutionAt: true,
  mitigation: true,
  closureNote: true,
  closedAt: true,
  relatedTaskId: true,
  relatedMilestoneId: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.RaidItemSelect;

const WORK_LOG_SELECT = {
  id: true,
  projectId: true,
  content: true,
  category: true,
  occurredAt: true,
  outcome: true,
  blocker: true,
  nextAction: true,
  durationMinutes: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WorkLogSelect;

/**
 * 「需关注 RAID」的数据库侧条件。
 *
 * 与 `raidAttentionReasons()` 同一套阈值：高风险（RISK 且评分 HIGH/CRITICAL）、
 * 目标日已过、无责任方。人工评分只有在**没有** override 时才看公式分，
 * 所以公式组合那一支显式加了 `riskScoreOverride: null`。
 */
function attentionRaidConditions(now: Date): Prisma.RaidItemWhereInput[] {
  return [
    { type: "RISK", riskScoreOverride: { gte: RAID_ATTENTION_MIN_OVERRIDE } },
    {
      type: "RISK",
      riskScoreOverride: null,
      OR: HIGH_RISK_SCORE_PAIRS.map((pair) => ({
        severity: pair.severity,
        likelihood: pair.likelihood,
      })),
    },
    { targetResolutionAt: { lt: now } },
    { ownerLabel: null },
  ];
}

export const dashboardService = {
  async getToday(ctx: ServiceContext = createServiceContext()): Promise<TodayDashboardDto> {
    const timeZone = ctx.timeZone;
    const now = ctx.now;
    const today = toLocalDate(now, timeZone);
    const todayRange = localDayRange(today, timeZone);
    // 「未来 14 天」= 今天起算的第 14 天结束时（含当天），边界由 @/lib/dates 给。
    const horizonEnd = localDayRange(addLocalDays(today, UPCOMING_MILESTONE_DAYS), timeZone)
      .endUtcExclusive;

    const taskOpen = {
      archivedAt: null,
      status: { notIn: [...TASK_CLOSED_STATUSES] },
    } satisfies Prisma.TaskWhereInput;

    const todayWhere: Prisma.TaskWhereInput = {
      ...taskOpen,
      // 今天到期，或计划开始日不晚于今天结束（进行中但没设截止日的也算今天的事）。
      OR: [
        { dueAt: { gte: todayRange.startUtc, lt: todayRange.endUtcExclusive } },
        { plannedStartAt: { lte: todayRange.endUtcExclusive } },
      ],
    };

    const overdueWhere: Prisma.TaskWhereInput = {
      ...taskOpen,
      dueAt: { lt: now },
    };

    const milestoneWhere: Prisma.MilestoneWhereInput = {
      status: { notIn: [...MILESTONE_CLOSED_STATUSES] },
      OR: [
        { plannedAt: { gte: todayRange.startUtc, lt: horizonEnd } },
        { forecastAt: { gte: todayRange.startUtc, lt: horizonEnd } },
      ],
    };

    const raidWhere: Prisma.RaidItemWhereInput = {
      status: { notIn: [...RAID_CLOSED_STATUSES] },
      OR: attentionRaidConditions(now),
    };

    const [
      todayRows,
      todayCount,
      overdueRows,
      overdueCount,
      milestoneRows,
      raidRows,
      raidCount,
      logRows,
      workoutRows,
      studyRows,
    ] = await Promise.all([
      ctx.prisma.task.findMany({
        where: todayWhere,
        select: TASK_SELECT,
        orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
        take: LIST_LIMIT,
      }),
      ctx.prisma.task.count({ where: todayWhere }),
      ctx.prisma.task.findMany({
        where: overdueWhere,
        select: TASK_SELECT,
        orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
        take: LIST_LIMIT,
      }),
      ctx.prisma.task.count({ where: overdueWhere }),
      ctx.prisma.milestone.findMany({
        where: milestoneWhere,
        select: MILESTONE_SELECT,
        orderBy: [{ forecastAt: "asc" }, { plannedAt: "asc" }, { id: "asc" }],
        take: LIST_LIMIT,
      }),
      ctx.prisma.raidItem.findMany({
        where: raidWhere,
        select: RAID_SELECT,
        /**
         * 目标解决日升序、**NULL 最后**。
         *
         * SQLite 默认把 NULL 排在最前，而「无目标日」恰恰是最常见的一种入选原因
         * （无责任方 / 高风险都可能没有目标日）。若按默认顺序取前 10，一条有日期
         * 的逾期高风险会被一堆无日期条目挤出榜单——那正是最该被看到的那条。
         * 这里只改排序，不扩大结果集。
         */
        orderBy: [
          { targetResolutionAt: { sort: "asc", nulls: "last" } },
          { identifiedAt: "asc" },
          { id: "asc" },
        ],
        take: LIST_LIMIT,
      }),
      ctx.prisma.raidItem.count({ where: raidWhere }),
      ctx.prisma.workLog.findMany({
        select: WORK_LOG_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        take: LIST_LIMIT,
      }),
      ctx.prisma.workoutSession.findMany({
        where: { occurredAt: { gte: todayRange.startUtc, lt: todayRange.endUtcExclusive } },
        select: { id: true, workoutType: true, durationMinutes: true },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      }),
      ctx.prisma.studySession.findMany({
        where: { occurredAt: { gte: todayRange.startUtc, lt: todayRange.endUtcExclusive } },
        select: {
          id: true,
          durationMinutes: true,
          goal: { select: { title: true } },
        },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      }),
    ]);

    return {
      localDate: today,
      timeZone,
      todayTasks: todayRows.map((row) => toTaskDto(row, timeZone, now)),
      overdueTasks: overdueRows.map((row) => toTaskDto(row, timeZone, now)),
      upcomingMilestones: milestoneRows.map((row) => toMilestoneDto(row, timeZone)),
      attentionRaid: raidRows.map((row) => toRaidItemDto(row, timeZone)),
      recentWorkLogs: logRows.map((row) => toWorkLogDto(row, timeZone)),
      personalToday: {
        workouts: workoutRows.map((row) => ({
          id: row.id,
          workoutType: row.workoutType,
          durationMinutes: row.durationMinutes,
        })),
        workoutMinutes: workoutRows.reduce((sum, row) => sum + (row.durationMinutes ?? 0), 0),
        studySessions: studyRows.map((row) => ({
          id: row.id,
          durationMinutes: row.durationMinutes,
          goalTitle: row.goal?.title ?? null,
        })),
        studyMinutes: studyRows.reduce((sum, row) => sum + row.durationMinutes, 0),
      },
      counts: {
        todayTasks: todayCount,
        overdueTasks: overdueCount,
        attentionRaid: raidCount,
      },
    };
  },
};
