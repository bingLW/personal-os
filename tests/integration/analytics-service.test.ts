import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyticsService } from "@/server/services/analytics-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { analyticsQuerySchema } from "@/modules/analytics/schemas";
import type { DistributionItemDto } from "@/modules/analytics/dto";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 2.1 A10：分析服务的集成断言。
 *
 * 期望值全部是**手算的**（注释里写清来源），没有拿服务自身输出反证。
 * 时间口径：NOW = 2026-12-05T02:00Z = 上海 2026-12-05 10:00；
 * 主数据集用自定义区间 2026-12-01 ~ 2026-12-07（恰好一个周一~周日周）。
 */
const NOW = new Date("2026-12-05T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";
const WEEK_STARTS_ON = 1;

function ctx(timeZone: string = TIME_ZONE): ServiceContext {
  // 必须注入临时库的 client；不传会落到全局单例（storage/test-placeholder.db）。
  return createServiceContext({ prisma: db.prisma, timeZone, now: NOW });
}

const RANGE_QUERY = analyticsQuerySchema.parse({
  range: "custom",
  fromLocalDate: "2026-12-01",
  toLocalDate: "2026-12-07",
  domain: "all",
});

function distributionCounts(items: readonly DistributionItemDto[]): Record<string, number> {
  return Object.fromEntries(items.map((item) => [item.key, item.count]));
}

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

describe("analyticsService — 混合数据（手算期望）", () => {
  beforeAll(async () => {
    const activeProject = await db.prisma.project.create({
      data: { name: "进行中项目", code: "AN-1", status: "ON_TRACK" },
    });
    await db.prisma.project.create({ data: { name: "已完成项目", code: "AN-2", status: "DONE" } });
    // 已归档项目：不进项目状态分布，也不进活跃项目数。
    await db.prisma.project.create({
      data: { name: "归档项目 A", code: "AN-3", status: "ARCHIVED", archivedAt: NOW },
    });
    await db.prisma.project.create({
      data: { name: "归档项目 B", code: "AN-4", status: "ON_HOLD", archivedAt: NOW },
    });

    // 任务：区间内创建 2 条、完成 2 条；逾期快照 1 条；归档/终结不参与。
    await db.prisma.task.create({
      data: {
        title: "区间内创建并完成",
        status: "DONE",
        createdAt: new Date("2026-12-01T03:00:00.000Z"),
        completedAt: new Date("2026-12-03T09:00:00.000Z"),
      },
    });
    await db.prisma.task.create({
      data: {
        title: "区间外创建、区间内完成",
        status: "DONE",
        createdAt: new Date("2026-11-20T03:00:00.000Z"),
        completedAt: new Date("2026-12-04T09:00:00.000Z"),
      },
    });
    await db.prisma.task.create({
      data: {
        title: "逾期待办",
        status: "TODO",
        createdAt: new Date("2026-12-02T03:00:00.000Z"),
        dueAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });
    await db.prisma.task.create({
      data: {
        title: "已归档逾期任务",
        status: "TODO",
        archivedAt: NOW,
        createdAt: new Date("2026-11-15T03:00:00.000Z"),
        dueAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });
    await db.prisma.task.create({
      data: {
        title: "已取消任务",
        status: "CANCELLED",
        createdAt: new Date("2026-11-15T03:00:00.000Z"),
        dueAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });

    // 里程碑：区间内达成 1；当前即将到期 1；当前逾期 1；取消/区间外达成不计。
    await db.prisma.milestone.create({
      data: {
        projectId: activeProject.id,
        name: "区间内达成",
        status: "ACHIEVED",
        completedAt: new Date("2026-12-02T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: activeProject.id,
        name: "未来计划",
        plannedAt: new Date("2026-12-10T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: activeProject.id,
        name: "计划日已过",
        plannedAt: new Date("2026-12-01T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: activeProject.id,
        name: "已取消",
        status: "CANCELLED",
        plannedAt: new Date("2026-12-01T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: activeProject.id,
        name: "区间外达成",
        status: "ACHIEVED",
        completedAt: new Date("2026-11-01T10:00:00.000Z"),
      },
    });

    // RAID：未关闭 2 条（RISK 1 天龄 / ISSUE 15 天龄）；关闭与接受各 1。
    await db.prisma.raidItem.create({
      data: {
        projectId: activeProject.id,
        type: "RISK",
        title: "未关闭高风险",
        status: "OPEN",
        severity: "CRITICAL",
        likelihood: "HIGH",
        ownerLabel: "我",
        identifiedAt: new Date("2026-12-04T02:00:00.000Z"),
      },
    });
    await db.prisma.raidItem.create({
      data: {
        projectId: activeProject.id,
        type: "ISSUE",
        title: "处理中问题",
        status: "IN_PROGRESS",
        ownerLabel: "我",
        identifiedAt: new Date("2026-11-20T02:00:00.000Z"),
      },
    });
    await db.prisma.raidItem.create({
      data: { projectId: activeProject.id, type: "DEPENDENCY", title: "已关闭依赖", status: "CLOSED" },
    });
    await db.prisma.raidItem.create({
      data: { projectId: activeProject.id, type: "ASSUMPTION", title: "已接受假设", status: "ACCEPTED" },
    });

    // 训练：区间内 2 次（力量 60 分 + 有氧 90 分）；区间外 1 次。
    await db.prisma.workoutSession.create({
      data: {
        workoutType: "STRENGTH",
        occurredAt: new Date("2026-12-04T02:00:00.000Z"),
        durationMinutes: 60,
        sets: {
          create: [
            { exerciseNameSnapshot: "深蹲", setOrder: 1, weight: 60, weightUnit: "kg", reps: 10 },
            { exerciseNameSnapshot: "硬拉", setOrder: 2, weight: 50, weightUnit: "lb", reps: 10 },
            // 单位缺失：不计容量，单列 excludedSets。
            { exerciseNameSnapshot: "哑铃", setOrder: 3, weight: 40, weightUnit: null, reps: 10 },
          ],
        },
      },
    });
    await db.prisma.workoutSession.create({
      data: {
        workoutType: "CARDIO",
        occurredAt: new Date("2026-12-02T02:00:00.000Z"),
        durationMinutes: 90,
      },
    });
    await db.prisma.workoutSession.create({
      data: {
        workoutType: "CARDIO",
        occurredAt: new Date("2026-11-10T02:00:00.000Z"),
        durationMinutes: 30,
      },
    });

    // 身体指标：同类型不同单位必须拆成不同系列。
    await db.prisma.bodyMetric.create({
      data: { metricType: "WEIGHT", value: 70, unit: "kg", measuredAt: new Date("2026-12-01T01:00:00.000Z") },
    });
    await db.prisma.bodyMetric.create({
      data: { metricType: "WEIGHT", value: 154, unit: "lb", measuredAt: new Date("2026-12-02T01:00:00.000Z") },
    });
    await db.prisma.bodyMetric.create({
      data: { metricType: "BODY_FAT", value: 20, unit: "%", measuredAt: new Date("2026-12-03T01:00:00.000Z") },
    });
    await db.prisma.bodyMetric.create({
      data: { metricType: "WEIGHT", value: 69.5, unit: "kg", measuredAt: new Date("2026-12-04T01:00:00.000Z") },
    });

    // 学习：进行中目标 g1（区间 40 + 区间外 100）、归档目标 g2（区间 20）、
    // 无记录目标 g3、未关联记录 15。
    const g1 = await db.prisma.learningGoal.create({
      data: { title: "英语", subject: "语言", status: "IN_PROGRESS" },
    });
    const g2 = await db.prisma.learningGoal.create({
      data: { title: "旧计划", subject: "语言", status: "ARCHIVED" },
    });
    await db.prisma.learningGoal.create({
      data: { title: "空目标", subject: "其它", status: "DONE" },
    });
    await db.prisma.studySession.create({
      data: {
        goalId: g1.id,
        occurredAt: new Date("2026-12-03T04:00:00.000Z"),
        durationMinutes: 40,
        content: "区间内学习",
      },
    });
    await db.prisma.studySession.create({
      data: {
        goalId: g1.id,
        occurredAt: new Date("2026-11-01T04:00:00.000Z"),
        durationMinutes: 100,
        content: "区间外学习",
      },
    });
    await db.prisma.studySession.create({
      data: {
        goalId: g2.id,
        occurredAt: new Date("2026-12-04T04:00:00.000Z"),
        durationMinutes: 20,
        content: "归档目标的历史学习",
      },
    });
    await db.prisma.studySession.create({
      data: {
        occurredAt: new Date("2026-12-05T04:00:00.000Z"),
        durationMinutes: 15,
        content: "未关联目标",
      },
    });

    // 工作日志：区间内 2 条，区间外 1 条。
    await db.prisma.workLog.create({
      data: { content: "日志一", occurredAt: new Date("2026-12-02T06:00:00.000Z") },
    });
    await db.prisma.workLog.create({
      data: { content: "日志二", occurredAt: new Date("2026-12-06T06:00:00.000Z") },
    });
    await db.prisma.workLog.create({
      data: { content: "日志三（区间外）", occurredAt: new Date("2026-11-01T06:00:00.000Z") },
    });
  });

  it("范围与总览：区间事件与当前快照分别计算", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(data.range).toMatchObject({
      key: "custom",
      fromLocalDate: "2026-12-01",
      toLocalDate: "2026-12-07",
      days: 7,
      timeZone: TIME_ZONE,
      weekStartsOn: WEEK_STARTS_ON,
    });
    expect(data.domain).toBe("all");

    expect(data.overview).toEqual({
      activeProjects: 1, // ON_TRACK；DONE 与归档都不算活跃
      completedTasks: 2, // completedAt 在区间内
      overdueTasks: 1, // 当前快照：未归档未终结且 dueAt < NOW
      openRaidItems: 2, // OPEN + IN_PROGRESS
      workoutCount: 2,
      workoutMinutes: 150, // 60 + 90
      studySessions: 3,
      studyMinutes: 75, // 40 + 20 + 15
      workLogs: 2,
    });
  });

  it("工作：状态分布是当前快照，趋势按周归桶", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(distributionCounts(data.work.projectStatus)).toMatchObject({
      ON_TRACK: 1,
      DONE: 1,
      ARCHIVED: 0,
      ON_HOLD: 0,
    });
    expect(distributionCounts(data.work.taskStatus)).toEqual({
      TODO: 1,
      IN_PROGRESS: 0,
      BLOCKED: 0,
      DONE: 2,
      CANCELLED: 1,
    });

    // 12-01 ~ 12-07 跨两个周桶：11-30（周一~12-06）和 12-07（仅当天）。
    expect(data.work.taskCreatedWeekly).toEqual([
      {
        weekStartLocalDate: "2026-11-30",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-06",
        count: 2,
      },
      {
        weekStartLocalDate: "2026-12-07",
        startLocalDate: "2026-12-07",
        endLocalDate: "2026-12-07",
        count: 0,
      },
    ]);
    expect(data.work.taskCompletedWeekly[0]).toMatchObject({
      weekStartLocalDate: "2026-11-30",
      count: 2,
    });
    expect(data.work.taskCompletedWeekly[1]).toMatchObject({
      weekStartLocalDate: "2026-12-07",
      count: 0,
    });

    expect(data.work.milestones).toEqual({ achievedInRange: 1, upcoming: 1, overdue: 1 });

    expect(distributionCounts(data.work.raidByType)).toEqual({
      RISK: 1,
      ASSUMPTION: 0,
      ISSUE: 1,
      DEPENDENCY: 0,
    });
    expect(distributionCounts(data.work.raidByStatus)).toEqual({
      OPEN: 1,
      IN_PROGRESS: 1,
      WAITING_EXTERNAL: 0,
      MITIGATED: 0,
      CLOSED: 1,
      ACCEPTED: 1,
    });
    expect(distributionCounts(data.work.raidOpenBySeverity)).toEqual({
      LOW: 0,
      MEDIUM: 0,
      HIGH: 0,
      CRITICAL: 1,
    });
    expect(data.work.raidAging.map((item) => item.count)).toEqual([1, 1, 0, 0]);
  });

  it("健身：时长、类型、单位隔离与容量换算", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(data.fitness.weekly).toEqual([
      {
        weekStartLocalDate: "2026-11-30",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-06",
        count: 2,
        minutes: 150,
      },
      {
        weekStartLocalDate: "2026-12-07",
        startLocalDate: "2026-12-07",
        endLocalDate: "2026-12-07",
        count: 0,
        minutes: 0,
      },
    ]);

    const byType = Object.fromEntries(data.fitness.byType.map((item) => [item.key, item]));
    expect(byType.STRENGTH).toMatchObject({ count: 1, minutes: 60 });
    expect(byType.CARDIO).toMatchObject({ count: 1, minutes: 90 });
    expect(byType.CYCLING).toMatchObject({ count: 0, minutes: 0 });
    expect(byType.CUSTOM).toMatchObject({ count: 0, minutes: 0 });

    // 60kg×10=600；50lb×10=226.796…；缺失单位的 40×10 被排除。
    expect(data.fitness.volume).toEqual({ totalKg: 826.8, includedSets: 2, excludedSets: 1 });

    const seriesKeys = data.fitness.bodyMetrics.map((series) => series.key).sort();
    expect(seriesKeys).toEqual(["BODY_FAT|%", "WEIGHT|kg", "WEIGHT|lb"]);
    const weightKg = data.fitness.bodyMetrics.find((series) => series.key === "WEIGHT|kg");
    expect(weightKg?.points).toEqual([
      { localDate: "2026-12-01", value: 70 },
      { localDate: "2026-12-04", value: 69.5 },
    ]);
  });

  it("学习：归档目标保留历史，未关联记录单列，目标累计全量统计", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(data.learning.weekly[0]).toMatchObject({
      weekStartLocalDate: "2026-11-30",
      count: 3,
      minutes: 75,
    });

    expect(data.learning.byGoal.map((goal) => [goal.title, goal.minutes, goal.sessions])).toEqual([
      ["英语", 40, 1],
      ["旧计划", 20, 1],
      ["未归属目标", 15, 1],
    ]);
    expect(data.learning.byGoal.find((goal) => goal.title === "旧计划")?.archived).toBe(true);

    expect(distributionCounts(data.learning.goalStatus)).toEqual({
      NOT_STARTED: 0,
      IN_PROGRESS: 1,
      PAUSED: 0,
      DONE: 1,
      ARCHIVED: 1,
    });

    expect(
      data.learning.goalTotals.map((goal) => [goal.title, goal.minutes, goal.sessions]),
    ).toEqual([
      ["英语", 140, 2], // 40 + 区间外 100，累计口径
      ["旧计划", 20, 1],
      ["未归属目标", 15, 1],
      ["空目标", 0, 0],
    ]);
  });

  it("跨领域：条数与时长分列，不合成时间占比", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(data.cross.weekly).toEqual([
      {
        weekStartLocalDate: "2026-11-30",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-06",
        workLogs: 2,
        workouts: 2,
        workoutMinutes: 150,
        studySessions: 3,
        studyMinutes: 75,
      },
      {
        weekStartLocalDate: "2026-12-07",
        startLocalDate: "2026-12-07",
        endLocalDate: "2026-12-07",
        workLogs: 0,
        workouts: 0,
        workoutMinutes: 0,
        studySessions: 0,
        studyMinutes: 0,
      },
    ]);
  });

  it("domain 只影响 DTO 标记，不改变统计口径", async () => {
    const fitnessOnly = analyticsQuerySchema.parse({
      range: "custom",
      fromLocalDate: "2026-12-01",
      toLocalDate: "2026-12-07",
      domain: "fitness",
    });
    const data = await analyticsService.get(fitnessOnly, ctx(), {
      weekStartsOn: WEEK_STARTS_ON,
    });

    expect(data.domain).toBe("fitness");
    expect(data.overview.workoutCount).toBe(2);
    expect(data.overview.completedTasks).toBe(2); // 仍被统计，只是页面不展示工作分区
  });

  it("weekStartsOn=0 时同一区间按周日切桶", async () => {
    const data = await analyticsService.get(RANGE_QUERY, ctx(), { weekStartsOn: 0 });
    expect(data.range.weekStartsOn).toBe(0);
    expect(data.fitness.weekly).toEqual([
      {
        weekStartLocalDate: "2026-11-29",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-05",
        count: 2,
        minutes: 150,
      },
      {
        weekStartLocalDate: "2026-12-06",
        startLocalDate: "2026-12-06",
        endLocalDate: "2026-12-07",
        count: 0,
        minutes: 0,
      },
    ]);
  });
});

describe("analyticsService — 空库", () => {
  let emptyDb: TestDatabase;

  beforeAll(async () => {
    emptyDb = await createTestDatabase();
  }, 180_000);

  afterAll(async () => {
    await emptyDb?.cleanup();
  });

  it("所有计数为 0、图表数组为空，不伪造任何数据", async () => {
    const data = await analyticsService.get(
      RANGE_QUERY,
      createServiceContext({ prisma: emptyDb.prisma, timeZone: TIME_ZONE, now: NOW }),
      { weekStartsOn: WEEK_STARTS_ON },
    );

    expect(data.overview).toEqual({
      activeProjects: 0,
      completedTasks: 0,
      overdueTasks: 0,
      openRaidItems: 0,
      workoutCount: 0,
      workoutMinutes: 0,
      studySessions: 0,
      studyMinutes: 0,
      workLogs: 0,
    });
    expect(Object.values(distributionCounts(data.work.projectStatus)).every((count) => count === 0)).toBe(true);
    expect(Object.values(distributionCounts(data.work.taskStatus)).every((count) => count === 0)).toBe(true);
    expect(data.work.taskCreatedWeekly).toEqual([
      {
        weekStartLocalDate: "2026-11-30",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-06",
        count: 0,
      },
      {
        weekStartLocalDate: "2026-12-07",
        startLocalDate: "2026-12-07",
        endLocalDate: "2026-12-07",
        count: 0,
      },
    ]);
    expect(data.work.milestones).toEqual({ achievedInRange: 0, upcoming: 0, overdue: 0 });

    expect(data.fitness.weekly[0]).toMatchObject({ count: 0, minutes: 0 });
    expect(data.fitness.byType.every((item) => item.count === 0 && item.minutes === 0)).toBe(true);
    expect(data.fitness.bodyMetrics).toEqual([]);
    expect(data.fitness.volume).toEqual({ totalKg: 0, includedSets: 0, excludedSets: 0 });

    expect(data.learning.weekly[0]).toMatchObject({ count: 0, minutes: 0 });
    expect(data.learning.byGoal).toEqual([]);
    expect(data.learning.goalTotals).toEqual([]);
    expect(data.cross.weekly[0]).toMatchObject({
      workLogs: 0,
      workouts: 0,
      workoutMinutes: 0,
      studySessions: 0,
      studyMinutes: 0,
    });
  });
});
