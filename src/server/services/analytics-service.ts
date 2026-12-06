import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import type {
  AnalyticsCrossDto,
  AnalyticsDto,
  AnalyticsFitnessDto,
  AnalyticsLearningDto,
  AnalyticsOverviewDto,
  AnalyticsWorkDto,
  BodyMetricSeriesDto,
  CrossWeekDto,
  LearningGoalShareDto,
  WeeklyCountDto,
  WeeklyMinutesDto,
  WorkoutTypeDistributionDto,
} from "@/modules/analytics/dto";
import {
  fixedDistribution,
  raidAgingDistribution,
} from "@/modules/analytics/rules/aggregate";
import { resolveAnalyticsRange } from "@/modules/analytics/rules/range";
import { computeStrengthVolume } from "@/modules/analytics/rules/volume";
import {
  buildWeekBuckets,
  countByWeek,
  sumMinutesByWeek,
  type WeekBucket,
} from "@/modules/analytics/rules/weeks";
import type { AnalyticsQuery } from "@/modules/analytics/schemas";
import {
  BODY_METRIC_TYPE_LABELS,
  WORKOUT_TYPES,
  WORKOUT_TYPE_LABELS,
  type WorkoutType,
} from "@/modules/fitness/schemas";
import {
  LEARNING_GOAL_STATUSES,
  LEARNING_GOAL_STATUS_LABELS,
} from "@/modules/learning/schemas";
import { RAID_CLOSED_STATUSES } from "@/modules/work/rules/raid-attention";
import { normalizeWeekStartsOn } from "@/modules/review/rules/week";
import type { WeekStartsOn } from "@/lib/dates";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  RAID_STATUSES,
  RAID_STATUS_LABELS,
  RAID_TYPES,
  RAID_TYPE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  type Severity,
} from "@/modules/work/enums";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * 分析中心（Phase 2.1 / A02）。
 *
 * 口径约定（页面必须原样展示，不做二次加工）：
 * - 区间事件按 `[起始日 00:00, 结束日次日 00:00)` 的 UTC 半开区间统计；
 * - 当前快照（项目/任务/RAID/里程碑状态）与区间无关，标为"当前"；
 * - 周分桶与周复盘同源（`weekStartLocalDate`），首尾桶按区间裁剪；
 * - 不返回评分、健康度、完成率、综合分——只有计数、时长、容量。
 *
 * 查询策略：区间内的明细一次性取出后在内存分桶，避免按周 / 按类型发 N 条 SQL。
 * 例外是"当前快照"的分布（groupBy）与少量 count。
 */
export const analyticsService = {
  async get(
    query: AnalyticsQuery,
    ctx: ServiceContext = createServiceContext(),
    options: { weekStartsOn?: WeekStartsOn | number | null } = {},
  ): Promise<AnalyticsDto> {
    const timeZone = ctx.timeZone;
    const now = ctx.now;
    const today = toLocalDate(now, timeZone);
    const range = resolveAnalyticsRange(query, today, timeZone);
    const { startUtc, endUtcExclusive } = range;
    const weekStartsOn = normalizeWeekStartsOn(options.weekStartsOn);
    const buckets = buildWeekBuckets(range.fromLocalDate, range.toLocalDate, weekStartsOn);

    const rangeTime = { gte: startUtc, lt: endUtcExclusive };
    const openTask = {
      archivedAt: null,
      status: { notIn: [...TASK_CLOSED_STATUSES] },
    } satisfies Prisma.TaskWhereInput;
    const openRaid = { status: { notIn: [...RAID_CLOSED_STATUSES] } } satisfies Prisma.RaidItemWhereInput;
    const openMilestone = {
      status: { notIn: [...MILESTONE_CLOSED_STATUSES] },
    } satisfies Prisma.MilestoneWhereInput;

    const [
      projectStatusRows,
      taskStatusRows,
      createdTaskRows,
      completedTaskRows,
      overdueTaskCount,
      achievedMilestoneCount,
      upcomingMilestoneCount,
      overdueMilestoneCount,
      openRaidRows,
      raidStatusRows,
      workoutRows,
      bodyMetricRows,
      studyRows,
      goalRows,
      goalTotalsRows,
      workLogRows,
    ] = await Promise.all([
      ctx.prisma.project.groupBy({
        by: ["status"],
        where: { archivedAt: null },
        _count: { _all: true },
      }),
      ctx.prisma.task.groupBy({
        by: ["status"],
        where: { archivedAt: null },
        _count: { _all: true },
      }),
      ctx.prisma.task.findMany({
        where: { createdAt: rangeTime },
        select: { createdAt: true },
      }),
      ctx.prisma.task.findMany({
        where: { completedAt: rangeTime },
        select: { completedAt: true },
      }),
      ctx.prisma.task.count({ where: { ...openTask, dueAt: { lt: now } } }),
      ctx.prisma.milestone.count({
        where: { status: "ACHIEVED", completedAt: rangeTime },
      }),
      ctx.prisma.milestone.count({
        where: { ...openMilestone, plannedAt: { gte: now } },
      }),
      ctx.prisma.milestone.count({
        where: { ...openMilestone, plannedAt: { lt: now } },
      }),
      ctx.prisma.raidItem.findMany({
        where: openRaid,
        select: { id: true, type: true, severity: true, identifiedAt: true },
      }),
      ctx.prisma.raidItem.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      ctx.prisma.workoutSession.findMany({
        where: { occurredAt: rangeTime },
        select: {
          occurredAt: true,
          durationMinutes: true,
          workoutType: true,
          sets: { select: { weight: true, weightUnit: true, reps: true } },
        },
      }),
      ctx.prisma.bodyMetric.findMany({
        where: { measuredAt: rangeTime },
        select: { metricType: true, value: true, unit: true, measuredAt: true },
        orderBy: [{ measuredAt: "asc" }, { id: "asc" }],
      }),
      ctx.prisma.studySession.findMany({
        where: { occurredAt: rangeTime },
        select: { occurredAt: true, durationMinutes: true, goalId: true },
      }),
      ctx.prisma.learningGoal.findMany({
        select: { id: true, title: true, status: true },
        orderBy: [{ title: "asc" }, { id: "asc" }],
      }),
      ctx.prisma.studySession.groupBy({
        by: ["goalId"],
        _count: { _all: true },
        _sum: { durationMinutes: true },
      }),
      ctx.prisma.workLog.findMany({
        where: { occurredAt: rangeTime },
        select: { occurredAt: true },
      }),
    ]);

    const workoutMinutesTotal = workoutRows.reduce(
      (sum, row) => sum + (row.durationMinutes ?? 0),
      0,
    );
    const studyMinutesTotal = studyRows.reduce((sum, row) => sum + row.durationMinutes, 0);
    // 分布只保留非零计数以外的固定键：0 也保留，方便页面说明"这一类确实是 0"。
    const projectStatusCounts = new Map(
      projectStatusRows.map((row) => [row.status, row._count._all]),
    );
    const activeProjects = PROJECT_STATUSES.filter(
      (status) => status !== "DONE" && status !== "ARCHIVED",
    ).reduce((sum, status) => sum + (projectStatusCounts.get(status) ?? 0), 0);

    const overview: AnalyticsOverviewDto = {
      activeProjects,
      completedTasks: completedTaskRows.length,
      overdueTasks: overdueTaskCount,
      openRaidItems: openRaidRows.length,
      workoutCount: workoutRows.length,
      workoutMinutes: workoutMinutesTotal,
      studySessions: studyRows.length,
      studyMinutes: studyMinutesTotal,
      workLogs: workLogRows.length,
    };

    const work = buildWork({
      projectStatusCounts,
      taskStatusCounts: new Map(taskStatusRows.map((row) => [row.status, row._count._all])),
      createdAts: createdTaskRows.map((row) => row.createdAt),
      completedAts: completedTaskRows.map((row) => row.completedAt as Date),
      buckets,
      timeZone,
      weekStartsOn,
      milestones: {
        achievedInRange: achievedMilestoneCount,
        upcoming: upcomingMilestoneCount,
        overdue: overdueMilestoneCount,
      },
      openRaidRows,
      raidStatusCounts: new Map(raidStatusRows.map((row) => [row.status, row._count._all])),
      now,
    });

    const fitness = buildFitness({
      workoutRows,
      bodyMetricRows,
      buckets,
      timeZone,
      weekStartsOn,
    });

    const learning = buildLearning({
      studyRows,
      goalRows,
      goalTotalsRows,
      buckets,
      timeZone,
      weekStartsOn,
    });

    const cross = buildCross({
      workLogAts: workLogRows.map((row) => row.occurredAt),
      workouts: workoutRows,
      studyRows,
      buckets,
      timeZone,
      weekStartsOn,
    });

    return {
      range: {
        key: range.key,
        fromLocalDate: range.fromLocalDate,
        toLocalDate: range.toLocalDate,
        days: range.days,
        timeZone,
        weekStartsOn,
        generatedAt: now.toISOString(),
      },
      domain: query.domain,
      overview,
      work,
      fitness,
      learning,
      cross,
    };
  },
};

const TASK_CLOSED_STATUSES = ["DONE", "CANCELLED"] as const;
const MILESTONE_CLOSED_STATUSES = ["ACHIEVED", "CANCELLED"] as const;

function toWeeklyCounts(
  buckets: readonly WeekBucket[],
  counts: ReadonlyMap<string, number>,
): WeeklyCountDto[] {
  return buckets.map((bucket) => ({
    weekStartLocalDate: bucket.weekStartLocalDate,
    startLocalDate: bucket.startLocalDate,
    endLocalDate: bucket.endLocalDate,
    count: counts.get(bucket.weekStartLocalDate) ?? 0,
  }));
}

function toWeeklyMinutes(
  buckets: readonly WeekBucket[],
  counts: ReadonlyMap<string, number>,
  minutes: ReadonlyMap<string, number>,
): WeeklyMinutesDto[] {
  return buckets.map((bucket) => ({
    weekStartLocalDate: bucket.weekStartLocalDate,
    startLocalDate: bucket.startLocalDate,
    endLocalDate: bucket.endLocalDate,
    count: counts.get(bucket.weekStartLocalDate) ?? 0,
    minutes: minutes.get(bucket.weekStartLocalDate) ?? 0,
  }));
}

function buildWork(input: {
  projectStatusCounts: ReadonlyMap<string, number>;
  taskStatusCounts: ReadonlyMap<string, number>;
  createdAts: readonly Date[];
  completedAts: readonly Date[];
  buckets: readonly WeekBucket[];
  timeZone: string;
  weekStartsOn: WeekStartsOn;
  milestones: AnalyticsWorkDto["milestones"];
  openRaidRows: readonly { type: string; severity: string | null; identifiedAt: Date }[];
  raidStatusCounts: ReadonlyMap<string, number>;
  now: Date;
}): AnalyticsWorkDto {
  const raidTypeCounts = new Map<string, number>();
  const riskSeverityCounts = new Map<string, number>();
  for (const row of input.openRaidRows) {
    raidTypeCounts.set(row.type, (raidTypeCounts.get(row.type) ?? 0) + 1);
    if (row.type === "RISK" && row.severity !== null) {
      riskSeverityCounts.set(row.severity, (riskSeverityCounts.get(row.severity) ?? 0) + 1);
    }
  }

  return {
    projectStatus: fixedDistribution(
      PROJECT_STATUSES,
      PROJECT_STATUS_LABELS as Record<string, string>,
      input.projectStatusCounts,
    ),
    taskCreatedWeekly: toWeeklyCounts(
      input.buckets,
      countByWeek(input.createdAts, input.buckets, input.timeZone, input.weekStartsOn),
    ),
    taskCompletedWeekly: toWeeklyCounts(
      input.buckets,
      countByWeek(input.completedAts, input.buckets, input.timeZone, input.weekStartsOn),
    ),
    taskStatus: fixedDistribution(
      TASK_STATUSES,
      TASK_STATUS_LABELS as Record<string, string>,
      input.taskStatusCounts,
    ),
    milestones: input.milestones,
    raidByType: fixedDistribution(
      RAID_TYPES,
      RAID_TYPE_LABELS as Record<string, string>,
      raidTypeCounts,
    ),
    raidByStatus: fixedDistribution(
      RAID_STATUSES,
      RAID_STATUS_LABELS as Record<string, string>,
      input.raidStatusCounts,
    ),
    raidOpenBySeverity: fixedDistribution(
      SEVERITIES,
      SEVERITY_LABELS as Record<Severity, string>,
      riskSeverityCounts,
    ),
    raidAging: raidAgingDistribution(
      input.openRaidRows.map((row) => row.identifiedAt),
      input.now,
    ),
  };
}

function buildFitness(input: {
  workoutRows: readonly {
    occurredAt: Date;
    durationMinutes: number | null;
    workoutType: string;
    sets: readonly { weight: number | null; weightUnit: string | null; reps: number | null }[];
  }[];
  bodyMetricRows: readonly {
    metricType: string;
    value: number;
    unit: string;
    measuredAt: Date;
  }[];
  buckets: readonly WeekBucket[];
  timeZone: string;
  weekStartsOn: WeekStartsOn;
}): AnalyticsFitnessDto {
  const instants = input.workoutRows.map((row) => row.occurredAt);
  const typeCounts = new Map<string, number>();
  const typeMinutes = new Map<string, number>();
  for (const row of input.workoutRows) {
    typeCounts.set(row.workoutType, (typeCounts.get(row.workoutType) ?? 0) + 1);
    typeMinutes.set(
      row.workoutType,
      (typeMinutes.get(row.workoutType) ?? 0) + (row.durationMinutes ?? 0),
    );
  }
  const byType: WorkoutTypeDistributionDto[] = WORKOUT_TYPES.map((type: WorkoutType) => ({
    key: type,
    label: WORKOUT_TYPE_LABELS[type],
    count: typeCounts.get(type) ?? 0,
    minutes: typeMinutes.get(type) ?? 0,
  }));

  const series = new Map<string, BodyMetricSeriesDto>();
  for (const row of input.bodyMetricRows) {
    const key = `${row.metricType}|${row.unit}`;
    let item = series.get(key);
    if (item === undefined) {
      item = {
        key,
        label: BODY_METRIC_TYPE_LABELS[row.metricType as keyof typeof BODY_METRIC_TYPE_LABELS] ?? row.metricType,
        unit: row.unit,
        points: [],
      };
      series.set(key, item);
    }
    item.points.push({ localDate: toLocalDate(row.measuredAt, input.timeZone), value: row.value });
  }

  const allSets = input.workoutRows.flatMap((row) => row.sets);

  return {
    weekly: toWeeklyMinutes(
      input.buckets,
      countByWeek(instants, input.buckets, input.timeZone, input.weekStartsOn),
      sumMinutesByWeek(input.workoutRows, input.buckets, input.timeZone, input.weekStartsOn),
    ),
    byType,
    bodyMetrics: [...series.values()],
    volume: computeStrengthVolume(allSets),
  };
}

function buildLearning(input: {
  studyRows: readonly { occurredAt: Date; durationMinutes: number; goalId: string | null }[];
  goalRows: readonly { id: string; title: string; status: string }[];
  goalTotalsRows: readonly {
    goalId: string | null;
    _count: { _all: number };
    _sum: { durationMinutes: number | null };
  }[];
  buckets: readonly WeekBucket[];
  timeZone: string;
  weekStartsOn: WeekStartsOn;
}): AnalyticsLearningDto {
  const goalById = new Map(input.goalRows.map((goal) => [goal.id, goal]));
  const rangeByGoal = new Map<string, { minutes: number; sessions: number }>();
  for (const row of input.studyRows) {
    const key = row.goalId ?? "unassigned";
    const entry = rangeByGoal.get(key) ?? { minutes: 0, sessions: 0 };
    entry.minutes += row.durationMinutes;
    entry.sessions += 1;
    rangeByGoal.set(key, entry);
  }

  const shareOf = (
    key: string,
    totals: { minutes: number; sessions: number },
  ): LearningGoalShareDto => {
    const goal = goalById.get(key);
    return {
      key,
      title: goal?.title ?? "未归属目标",
      status: goal?.status ?? "UNASSIGNED",
      minutes: totals.minutes,
      sessions: totals.sessions,
      archived: goal?.status === "ARCHIVED",
    };
  };

  const byGoal = [...rangeByGoal.entries()]
    .map(([key, totals]) => shareOf(key, totals))
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        right.sessions - left.sessions ||
        left.title.localeCompare(right.title),
    );

  const totalsByGoal = new Map(
    input.goalTotalsRows.map((row) => [
      row.goalId ?? "unassigned",
      { minutes: row._sum.durationMinutes ?? 0, sessions: row._count._all },
    ]),
  );
  const goalStatusCounts = new Map<string, number>();
  for (const goal of input.goalRows) {
    goalStatusCounts.set(goal.status, (goalStatusCounts.get(goal.status) ?? 0) + 1);
  }

  const goalTotals: LearningGoalShareDto[] = input.goalRows.map((goal) =>
    shareOf(goal.id, totalsByGoal.get(goal.id) ?? { minutes: 0, sessions: 0 }),
  );
  const unassignedTotals = totalsByGoal.get("unassigned");
  if (unassignedTotals !== undefined && unassignedTotals.sessions > 0) {
    goalTotals.push(shareOf("unassigned", unassignedTotals));
  }
  goalTotals.sort(
    (left, right) =>
      right.minutes - left.minutes ||
      right.sessions - left.sessions ||
      left.title.localeCompare(right.title),
  );

  return {
    weekly: toWeeklyMinutes(
      input.buckets,
      countByWeek(
        input.studyRows.map((row) => row.occurredAt),
        input.buckets,
        input.timeZone,
        input.weekStartsOn,
      ),
      sumMinutesByWeek(input.studyRows, input.buckets, input.timeZone, input.weekStartsOn),
    ),
    byGoal,
    goalStatus: fixedDistribution(
      LEARNING_GOAL_STATUSES,
      LEARNING_GOAL_STATUS_LABELS as Record<string, string>,
      goalStatusCounts,
    ),
    goalTotals,
  };
}

function buildCross(input: {
  workLogAts: readonly Date[];
  workouts: readonly { occurredAt: Date; durationMinutes: number | null }[];
  studyRows: readonly { occurredAt: Date; durationMinutes: number }[];
  buckets: readonly WeekBucket[];
  timeZone: string;
  weekStartsOn: WeekStartsOn;
}): AnalyticsCrossDto {
  const workLogCounts = countByWeek(input.workLogAts, input.buckets, input.timeZone, input.weekStartsOn);
  const workoutCounts = countByWeek(
    input.workouts.map((row) => row.occurredAt),
    input.buckets,
    input.timeZone,
    input.weekStartsOn,
  );
  const workoutMinutes = sumMinutesByWeek(input.workouts, input.buckets, input.timeZone, input.weekStartsOn);
  const studyCounts = countByWeek(
    input.studyRows.map((row) => row.occurredAt),
    input.buckets,
    input.timeZone,
    input.weekStartsOn,
  );
  const studyMinutes = sumMinutesByWeek(input.studyRows, input.buckets, input.timeZone, input.weekStartsOn);

  const weekly: CrossWeekDto[] = input.buckets.map((bucket) => ({
    weekStartLocalDate: bucket.weekStartLocalDate,
    startLocalDate: bucket.startLocalDate,
    endLocalDate: bucket.endLocalDate,
    workLogs: workLogCounts.get(bucket.weekStartLocalDate) ?? 0,
    workouts: workoutCounts.get(bucket.weekStartLocalDate) ?? 0,
    workoutMinutes: workoutMinutes.get(bucket.weekStartLocalDate) ?? 0,
    studySessions: studyCounts.get(bucket.weekStartLocalDate) ?? 0,
    studyMinutes: studyMinutes.get(bucket.weekStartLocalDate) ?? 0,
  }));

  return { weekly };
}
