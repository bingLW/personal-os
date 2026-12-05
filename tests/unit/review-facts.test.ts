import { describe, expect, it } from "vitest";
import {
  dailyFactRows,
  formatDuration,
  formatFactValue,
  isFactsEmpty,
  weeklyFactRows,
} from "@/components/review/facts";
import type { DailyFactsDto, WeeklyFactsDto } from "@/modules/review/dto";

/**
 * 复盘事实统计的展示规则（T32）。
 *
 * 纯函数、不连库。钉三件事：
 * 1. 行的**顺序**（验收按顺序读，顺序变了就是"看起来少了一项"）；
 * 2. 行的**单位**（条数 vs 分钟，混了就是数字对不上）；
 * 3. 时长**格式化**（60 → "1 小时" 而不是 "0 小时 60 分"）。
 */

const DAILY_ZERO: DailyFactsDto = {
  localDate: "2026-12-03",
  timeZone: "Asia/Shanghai",
  completedTasks: 0,
  createdTasks: 0,
  overdueTasks: 0,
  workLogs: 0,
  workoutCount: 0,
  workoutMinutes: 0,
  studyMinutes: 0,
  captures: 0,
};

const WEEKLY_ZERO: WeeklyFactsDto = {
  weekStartLocalDate: "2026-11-30",
  weekEndLocalDate: "2026-12-06",
  timeZone: "Asia/Shanghai",
  completedTasks: 0,
  overdueTasks: 0,
  milestonesAchieved: 0,
  raidOpened: 0,
  raidClosed: 0,
  workLogs: 0,
  workoutCount: 0,
  workoutMinutes: 0,
  studyMinutes: 0,
};

describe("formatDuration", () => {
  it("不足一小时按分钟，整小时不带「0 分」", () => {
    expect(formatDuration(0)).toBe("0 分钟");
    expect(formatDuration(45)).toBe("45 分钟");
    expect(formatDuration(59)).toBe("59 分钟");
    expect(formatDuration(60)).toBe("1 小时");
    expect(formatDuration(120)).toBe("2 小时");
  });

  it("超过一小时带余数分钟", () => {
    expect(formatDuration(75)).toBe("1 小时 15 分");
    expect(formatDuration(125)).toBe("2 小时 5 分");
    expect(formatDuration(1440)).toBe("24 小时");
  });

  it("非法输入当 0，不抛错也不显示 NaN", () => {
    expect(formatDuration(-30)).toBe("0 分钟");
    expect(formatDuration(Number.NaN)).toBe("0 分钟");
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("0 分钟");
    // 小数向下取整：分钟不是连续量
    expect(formatDuration(75.9)).toBe("1 小时 15 分");
  });
});

describe("dailyFactRows — 8 行、顺序与单位固定", () => {
  it("顺序与字段一一对应", () => {
    const rows = dailyFactRows(DAILY_ZERO);
    expect(rows.map((row) => row.key)).toEqual([
      "completedTasks",
      "createdTasks",
      "overdueTasks",
      "workLogs",
      "workoutCount",
      "workoutMinutes",
      "studyMinutes",
      "captures",
    ]);
    expect(rows.map((row) => row.label)).toEqual([
      "完成任务",
      "新建任务",
      "逾期任务",
      "工作日志",
      "训练次数",
      "训练总时长",
      "学习时长",
      "快速记录",
    ]);
  });

  it("只有两个时长字段用 minutes，其余都是条数", () => {
    const rows = dailyFactRows(DAILY_ZERO);
    const minutes = rows.filter((row) => row.unit === "minutes").map((row) => row.key);
    expect(minutes).toEqual(["workoutMinutes", "studyMinutes"]);
  });

  it("数值原样搬运，不做任何换算", () => {
    const rows = dailyFactRows({
      ...DAILY_ZERO,
      completedTasks: 3,
      workoutMinutes: 75,
      studyMinutes: 30,
    });
    const byKey = new Map(rows.map((row) => [row.key, row.value]));
    expect(byKey.get("completedTasks")).toBe(3);
    expect(byKey.get("workoutMinutes")).toBe(75);
    expect(byKey.get("studyMinutes")).toBe(30);
  });
});

describe("weeklyFactRows — 9 行、顺序与单位固定", () => {
  it("顺序与字段一一对应", () => {
    const rows = weeklyFactRows(WEEKLY_ZERO);
    expect(rows.map((row) => row.key)).toEqual([
      "completedTasks",
      "overdueTasks",
      "milestonesAchieved",
      "raidOpened",
      "raidClosed",
      "workLogs",
      "workoutCount",
      "workoutMinutes",
      "studyMinutes",
    ]);
  });

  it("只有两个时长字段用 minutes", () => {
    const rows = weeklyFactRows(WEEKLY_ZERO);
    const minutes = rows.filter((row) => row.unit === "minutes").map((row) => row.key);
    expect(minutes).toEqual(["workoutMinutes", "studyMinutes"]);
  });
});

describe("formatFactValue", () => {
  it("条数用量词，时长走 formatDuration", () => {
    expect(formatFactValue({ key: "a", label: "A", value: 3, unit: "count" })).toBe("3 条");
    expect(formatFactValue({ key: "b", label: "B", value: 0, unit: "count" })).toBe("0 条");
    expect(
      formatFactValue({ key: "c", label: "C", value: 1, unit: "count", countUnit: "次" }),
    ).toBe("1 次");
    expect(
      formatFactValue({ key: "d", label: "D", value: 2, unit: "count", countUnit: "个" }),
    ).toBe("2 个");
    expect(formatFactValue({ key: "e", label: "E", value: 75, unit: "minutes" })).toBe(
      "1 小时 15 分",
    );
  });

  it("量词按行给：任务用「个」、训练用「次」、日志与 RAID 用「条」", () => {
    const daily = dailyFactRows(DAILY_ZERO);
    const weekly = weeklyFactRows(WEEKLY_ZERO);
    const unitOf = (rows: readonly { key: string; countUnit?: string }[], key: string) =>
      rows.find((row) => row.key === key)?.countUnit;

    expect(unitOf(daily, "completedTasks")).toBe("个");
    expect(unitOf(daily, "workoutCount")).toBe("次");
    expect(unitOf(daily, "workLogs")).toBe("条");
    expect(unitOf(daily, "captures")).toBe("条");

    expect(unitOf(weekly, "milestonesAchieved")).toBe("个");
    expect(unitOf(weekly, "raidOpened")).toBe("条");
    expect(unitOf(weekly, "workoutCount")).toBe("次");
  });
});

describe("isFactsEmpty", () => {
  it("全 0 才算空，有一个非 0 就不算", () => {
    expect(isFactsEmpty(dailyFactRows(DAILY_ZERO))).toBe(true);
    expect(isFactsEmpty(weeklyFactRows(WEEKLY_ZERO))).toBe(true);

    expect(isFactsEmpty(dailyFactRows({ ...DAILY_ZERO, captures: 1 }))).toBe(false);
    expect(isFactsEmpty(weeklyFactRows({ ...WEEKLY_ZERO, raidClosed: 2 }))).toBe(false);
  });
});
