import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dashboardService } from "@/server/services/dashboard-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 1 T23：今日总览只反映数据库事实。
 *
 * 断言口径：分区的数量必须与 DB 查询一致（不是"看起来有几条"），
 * 空库必须全 0，时区边界必须按 owner 时区而非服务器时区。
 */
let db: TestDatabase;

/** 固定"现在"：2026-12-05T02:00Z = 上海 2026-12-05 10:00（本地今天 = 12-05）。 */
const NOW = new Date("2026-12-05T02:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

function makeCtx(now: Date = NOW, timeZone: string = TIME_ZONE): ServiceContext {
  return createServiceContext({ prisma: db.prisma, timeZone, now });
}

beforeAll(async () => {
  db = await createTestDatabase();
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

describe("dashboardService — 空库", () => {
  it("五个分区都是空数组、counts 全 0，且不返回任何评分/进度字段", async () => {
    const data = await dashboardService.getToday(makeCtx());

    expect(data.todayTasks).toEqual([]);
    expect(data.overdueTasks).toEqual([]);
    expect(data.upcomingMilestones).toEqual([]);
    expect(data.attentionRaid).toEqual([]);
    expect(data.recentWorkLogs).toEqual([]);
    expect(data.personalToday).toEqual({
      workouts: [],
      workoutMinutes: 0,
      studySessions: [],
      studyMinutes: 0,
    });
    expect(data.counts).toEqual({ todayTasks: 0, overdueTasks: 0, attentionRaid: 0 });
    expect(data.localDate).toBe("2026-12-05");
    expect(data.timeZone).toBe(TIME_ZONE);

    // 契约白名单：多一个字段（如 score/progress/health）都算破坏"不虚构统计"。
    expect(Object.keys(data).sort()).toEqual([
      "attentionRaid",
      "counts",
      "localDate",
      "overdueTasks",
      "personalToday",
      "recentWorkLogs",
      "timeZone",
      "todayTasks",
      "upcomingMilestones",
    ]);
    expect(Object.keys(data.counts).sort()).toEqual([
      "attentionRaid",
      "overdueTasks",
      "todayTasks",
    ]);
  });
});

describe("dashboardService — 混合数据", () => {
  let todayTaskIds: string[];
  let overdueTaskIds: string[];

  beforeAll(async () => {
    const project = await db.prisma.project.create({
      data: { name: "首页验收项目", code: "DASH-1" },
    });

    // 今日任务三种命中方式：今天到期 / 计划开始日不晚于今天 / 今天已到期但已过时刻
    const todayTask = await db.prisma.task.create({
      data: { title: "今天到期的任务", dueAt: new Date("2026-12-05T12:00:00.000Z") },
    });
    const plannedTask = await db.prisma.task.create({
      data: { title: "计划今天开始的任务", plannedStartAt: new Date("2026-12-03T00:00:00.000Z") },
    });
    const overdueTodayTask = await db.prisma.task.create({
      data: { title: "今天上午已逾期", dueAt: new Date("2026-12-05T01:00:00.000Z") },
    });
    // 昨天到期：只算逾期，不算今天
    const yesterdayTask = await db.prisma.task.create({
      data: { title: "昨天该完成的", dueAt: new Date("2026-12-04T15:00:00.000Z") },
    });
    // 终态与归档都不进首页
    await db.prisma.task.create({
      data: {
        title: "已完成任务",
        status: "DONE",
        completedAt: NOW,
        dueAt: new Date("2026-12-05T12:00:00.000Z"),
      },
    });
    await db.prisma.task.create({
      data: {
        title: "已归档任务",
        archivedAt: NOW,
        dueAt: new Date("2026-12-05T12:00:00.000Z"),
      },
    });

    todayTaskIds = [todayTask.id, plannedTask.id, overdueTodayTask.id];
    overdueTaskIds = [yesterdayTask.id, overdueTodayTask.id];

    // 里程碑：未来 14 天内的计划/预测各一条；达成的、取消的、超窗口的都不进
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "两周内的计划里程碑",
        plannedAt: new Date("2026-12-07T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "两周内的预测里程碑",
        forecastAt: new Date("2026-12-15T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "已达成里程碑",
        status: "ACHIEVED",
        plannedAt: new Date("2026-12-08T10:00:00.000Z"),
        completedAt: new Date("2026-12-04T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "已取消里程碑",
        status: "CANCELLED",
        plannedAt: new Date("2026-12-09T10:00:00.000Z"),
      },
    });
    await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "一个月后里程碑",
        plannedAt: new Date("2027-01-20T10:00:00.000Z"),
      },
    });

    // RAID：高风险 / 目标日已过 / 无责任方，各一条；另外三条不应被选中
    await db.prisma.raidItem.create({
      data: {
        projectId: project.id,
        type: "RISK",
        title: "高风险项",
        severity: "CRITICAL",
        likelihood: "HIGH",
        ownerLabel: "我",
        targetResolutionAt: new Date("2027-01-01T00:00:00.000Z"),
      },
    });
    await db.prisma.raidItem.create({
      data: { projectId: project.id, type: "ISSUE", title: "没有责任方的问题" },
    });
    await db.prisma.raidItem.create({
      data: {
        projectId: project.id,
        type: "DEPENDENCY",
        title: "目标日已过的依赖",
        ownerLabel: "我",
        targetResolutionAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });
    await db.prisma.raidItem.create({
      data: {
        projectId: project.id,
        type: "RISK",
        title: "低风险且有人负责",
        severity: "LOW",
        likelihood: "LOW",
        ownerLabel: "我",
        targetResolutionAt: new Date("2027-01-01T00:00:00.000Z"),
      },
    });
    await db.prisma.raidItem.create({
      data: {
        projectId: project.id,
        type: "RISK",
        title: "已关闭的高风险",
        status: "CLOSED",
        severity: "CRITICAL",
        likelihood: "HIGH",
        ownerLabel: "我",
        closedAt: NOW,
        closureNote: "已处理",
      },
    });
    await db.prisma.raidItem.create({
      data: { projectId: project.id, type: "ISSUE", title: "已接受的问题", status: "ACCEPTED" },
    });

    // 工作日志：11 条，最新一条内容可断言
    for (let index = 0; index < 11; index += 1) {
      await db.prisma.workLog.create({
        data: {
          projectId: project.id,
          content: `日志 ${index}`,
          occurredAt: new Date(Date.UTC(2026, 11, 1, index, 0, 0)),
        },
      });
    }
  });

  it("五个分区的条目与 DB 事实一致（含排除规则）", async () => {
    const data = await dashboardService.getToday(makeCtx());

    expect(data.todayTasks.map((task) => task.id).sort()).toEqual([...todayTaskIds].sort());
    expect(data.counts.todayTasks).toBe(todayTaskIds.length);
    expect(
      await db.prisma.task.count({
        where: {
          archivedAt: null,
          status: { notIn: ["DONE", "CANCELLED"] },
          OR: [
            {
              dueAt: {
                gte: new Date("2026-12-04T16:00:00.000Z"),
                lt: new Date("2026-12-05T16:00:00.000Z"),
              },
            },
            { plannedStartAt: { lte: new Date("2026-12-05T16:00:00.000Z") } },
          ],
        },
      }),
    ).toBe(data.counts.todayTasks);

    expect(data.overdueTasks.map((task) => task.id).sort()).toEqual([...overdueTaskIds].sort());
    expect(data.counts.overdueTasks).toBe(overdueTaskIds.length);
    expect(data.overdueTasks.every((task) => task.dueState === "OVERDUE")).toBe(true);

    expect(data.upcomingMilestones.map((item) => item.name).sort()).toEqual(
      ["两周内的计划里程碑", "两周内的预测里程碑"].sort(),
    );

    expect(data.attentionRaid.map((item) => item.title).sort()).toEqual(
      ["目标日已过的依赖", "高风险项", "没有责任方的问题"].sort(),
    );
    expect(data.counts.attentionRaid).toBe(3);
    // 高风险项必须是 RISK 评分档 HIGH/CRITICAL；非 RISK 没有评分模型。
    const highRisk = data.attentionRaid.find((item) => item.title === "高风险项");
    expect(highRisk?.risk?.band).toBe("CRITICAL");
    expect(data.attentionRaid.find((item) => item.title === "没有责任方的问题")?.risk).toBeNull();

    expect(data.recentWorkLogs).toHaveLength(10);
    expect(data.recentWorkLogs[0]?.content).toBe("日志 10");
  });

  it("列表上限 10 条，但 counts 仍等于真实总数", async () => {
    for (let index = 0; index < 12; index += 1) {
      await db.prisma.task.create({
        data: {
          title: `补足上限的任务 ${index}`,
          dueAt: new Date("2026-12-05T06:00:00.000Z"),
        },
      });
    }

    const data = await dashboardService.getToday(makeCtx());
    expect(data.todayTasks).toHaveLength(10);
    expect(data.counts.todayTasks).toBe(15);
  });
});

describe("dashboardService — 需关注 RAID 的「空目标日」排序", () => {
  /**
   * 独立建库：这条用例要造 12 条 RAID，塞进上面那个库里会把 counts 断言全部带偏。
   *
   * 背景：SQLite 默认 `ORDER BY x ASC` 把 NULL 排在最前。若无目标日的条目超过 10 条，
   * 一条「目标日已过的高风险」会被挤出前 10——它恰恰是最该被看到的那条。
   */
  let sortDb: TestDatabase;

  beforeAll(async () => {
    sortDb = await createTestDatabase();
  }, 180_000);

  afterAll(async () => {
    await sortDb?.cleanup();
  });

  it("11 条无目标日 + 1 条目标日已过：有日期的那条排第一，counts 仍为 12", async () => {
    const project = await sortDb.prisma.project.create({
      data: { name: "排序用项目", code: "DASH-SORT" },
    });

    // 11 条：没有目标日、没有责任方 → 只靠「无责任方」入选，且 identifiedAt 都更早
    // （如果排序退化成 NULL 在前，它们会占满前 10 个位置）。
    for (let index = 0; index < 11; index += 1) {
      await sortDb.prisma.raidItem.create({
        data: {
          projectId: project.id,
          type: "ASSUMPTION",
          title: `无目标日的假设 ${index}`,
          identifiedAt: new Date(Date.UTC(2026, 10, 1, index)),
        },
      });
    }

    const overdueRisk = await sortDb.prisma.raidItem.create({
      data: {
        projectId: project.id,
        type: "RISK",
        title: "目标日已过的高风险",
        severity: "CRITICAL",
        likelihood: "HIGH",
        ownerLabel: "我",
        targetResolutionAt: new Date("2026-12-01T00:00:00.000Z"),
        identifiedAt: new Date("2026-11-30T00:00:00.000Z"),
      },
    });

    const data = await dashboardService.getToday(
      createServiceContext({ prisma: sortDb.prisma, timeZone: TIME_ZONE, now: NOW }),
    );

    expect(data.counts.attentionRaid).toBe(12);
    expect(data.attentionRaid).toHaveLength(10);
    // 键断言：有目标日（且已过）的那条必须在榜，而且排最前。
    expect(data.attentionRaid.map((item) => item.id)).toContain(overdueRisk.id);
    expect(data.attentionRaid[0]?.id).toBe(overdueRisk.id);
    // 其余 9 条来自「无目标日」，目标日字段确实是 null。
    expect(data.attentionRaid.slice(1).every((item) => item.targetResolutionLocalDate === null)).toBe(
      true,
    );
  });
});

describe("dashboardService — 时区边界", () => {
  it("上海跨午夜：同一条「昨日 23:00 到期」在上海不算今天，在 UTC 算今天；逾期两边都命中", async () => {
    // now = 上海 2026-12-05 01:00（= 2026-12-04T17:00Z）
    const boundaryNow = new Date("2026-12-04T17:00:00.000Z");
    // 上海 2026-12-04 23:00（= 2026-12-04T15:00Z）：UTC 视角的 12-04 白天
    const task = await db.prisma.task.create({
      data: { title: "跨午夜任务", dueAt: new Date("2026-12-04T15:00:00.000Z") },
    });

    const shanghai = await dashboardService.getToday(makeCtx(boundaryNow, "Asia/Shanghai"));
    expect(shanghai.localDate).toBe("2026-12-05");
    // 它在上海属于"昨天"，所以不进今日分区；逾期判定是纯 UTC 比较，与本地日期无关。
    expect(shanghai.todayTasks.map((item) => item.id)).not.toContain(task.id);
    expect(shanghai.overdueTasks.map((item) => item.id)).toContain(task.id);

    const utc = await dashboardService.getToday(makeCtx(boundaryNow, "UTC"));
    expect(utc.localDate).toBe("2026-12-04");
    // UTC 视角它就在"今天"，所以同时出现在今日与逾期两个分区（这是预期行为）。
    expect(utc.todayTasks.map((item) => item.id)).toContain(task.id);
    expect(utc.overdueTasks.map((item) => item.id)).toContain(task.id);
  });
});

describe("dashboardService — 今日健身与学习（E3）", () => {
  it("只汇总今天发生的训练与学习；昨天的记录、未关联目标都按真实归属处理", async () => {
    await db.prisma.workoutSession.create({
      data: {
        workoutType: "STRENGTH",
        occurredAt: new Date("2026-12-05T00:30:00.000Z"),
        durationMinutes: 45,
      },
    });
    // 上海 12-04 12:00：属于昨天，不该进今天的汇总。
    await db.prisma.workoutSession.create({
      data: {
        workoutType: "CARDIO",
        occurredAt: new Date("2026-12-04T04:00:00.000Z"),
        durationMinutes: 30,
      },
    });
    const goal = await db.prisma.learningGoal.create({
      data: { title: "今日学习目标", subject: "测试" },
    });
    await db.prisma.studySession.create({
      data: {
        goalId: goal.id,
        occurredAt: new Date("2026-12-05T01:00:00.000Z"),
        durationMinutes: 25,
        content: "关联目标的学习",
      },
    });
    await db.prisma.studySession.create({
      data: {
        occurredAt: new Date("2026-12-05T01:30:00.000Z"),
        durationMinutes: 15,
        content: "未关联目标的学习",
      },
    });

    const data = await dashboardService.getToday(makeCtx());

    expect(data.personalToday.workoutMinutes).toBe(45);
    expect(data.personalToday.workouts).toHaveLength(1);
    expect(data.personalToday.workouts[0]?.workoutType).toBe("STRENGTH");
    expect(data.personalToday.studyMinutes).toBe(40);
    expect(data.personalToday.studySessions.map((session) => session.goalTitle)).toEqual([
      "今日学习目标",
      null,
    ]);
  });
});

describe("dashboard route — 未登录拒绝", () => {
  it("无 Cookie 的 GET /api/dashboard/today 返回 401", async () => {
    const { GET } = await import("@/app/api/dashboard/today/route");
    const response = await GET(new NextRequest("http://localhost:3000/api/dashboard/today"), {});

    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });
});
