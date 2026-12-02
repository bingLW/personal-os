import { describe, expect, it } from "vitest";
import {
  endOfLocalDayUtc,
  isTaskOverdue,
  taskDueState,
  taskViewRange,
  type TaskDueInput,
  type TaskDueState,
} from "@/modules/work/rules/task-overdue";

/** phase1-design.md §4.2 全部 8 条向量 + DST / 跨午夜重点。 */
const VECTORS: readonly {
  name: string;
  input: TaskDueInput;
  now: string;
  timeZone: string;
  expected: TaskDueState;
}[] = [
  {
    name: "刚好到期不算逾期",
    input: { status: "TODO", dueAt: new Date("2026-12-01T00:00:00.000Z") },
    now: "2026-12-01T00:00:00.000Z",
    timeZone: "UTC",
    expected: "DUE_TODAY",
  },
  {
    name: "过期 1ms 即逾期",
    input: { status: "TODO", dueAt: new Date("2026-11-30T23:59:59.999Z") },
    now: "2026-12-01T00:00:00.000Z",
    timeZone: "UTC",
    expected: "OVERDUE",
  },
  {
    name: "已完成但日期已过不报逾期",
    input: { status: "DONE", dueAt: new Date("2026-11-01T00:00:00.000Z") },
    now: "2026-12-01T00:00:00.000Z",
    timeZone: "UTC",
    expected: "CLOSED",
  },
  {
    name: "已取消但日期已过不报逾期",
    input: { status: "CANCELLED", dueAt: new Date("2026-11-01T00:00:00.000Z") },
    now: "2026-12-01T00:00:00.000Z",
    timeZone: "UTC",
    expected: "CLOSED",
  },
  {
    name: "无截止日",
    input: { status: "IN_PROGRESS", dueAt: null },
    now: "2026-12-01T00:00:00.000Z",
    timeZone: "UTC",
    expected: "NO_DUE_DATE",
  },
  {
    name: "上海当地 23:59 已过 1 分钟（反例：不能按地历日期比较）",
    input: { status: "TODO", dueAt: new Date("2026-12-01T15:59:00.000Z") },
    now: "2026-12-01T16:00:00.000Z",
    timeZone: "Asia/Shanghai",
    expected: "OVERDUE",
  },
  {
    name: "上海当地 13:00 已过 1 小时",
    input: { status: "TODO", dueAt: new Date("2026-12-01T04:00:00.000Z") },
    now: "2026-12-01T05:00:00.000Z",
    timeZone: "Asia/Shanghai",
    expected: "OVERDUE",
  },
  {
    name: "上海当地次日 18:00 落在当地今天",
    input: { status: "TODO", dueAt: new Date("2026-12-02T10:00:00.000Z") },
    now: "2026-12-01T16:00:00.000Z",
    timeZone: "Asia/Shanghai",
    expected: "DUE_TODAY",
  },
];

describe("taskDueState", () => {
  it.each(VECTORS)("$name", ({ input, now, timeZone, expected }) => {
    expect(taskDueState(input, new Date(now), timeZone)).toBe(expected);
  });

  it("DST 春季前跳日：endOfLocalDayUtc 落在 23 小时后的 23:59:59.999", () => {
    const due = endOfLocalDayUtc("2026-03-08", "America/New_York");
    expect(due.toISOString()).toBe("2026-03-09T03:59:59.999Z");
    const start = new Date("2026-03-08T05:00:00.000Z");
    expect((due.getTime() + 1 - start.getTime()) / 3_600_000).toBe(23);
    expect(
      taskDueState({ status: "TODO", dueAt: due }, new Date("2026-03-09T04:00:00.000Z"), "America/New_York"),
    ).toBe("OVERDUE");
  });

  it("DST 秋季回拨日：当地一天是 25 小时", () => {
    const due = endOfLocalDayUtc("2026-11-01", "America/New_York");
    expect(due.toISOString()).toBe("2026-11-02T04:59:59.999Z");
    const start = new Date("2026-11-01T04:00:00.000Z");
    expect((due.getTime() + 1 - start.getTime()) / 3_600_000).toBe(25);
  });

  it("跨午夜：UTC 已是 12-02，但上海仍是 12-01，today 区间覆盖到 16:00Z", () => {
    const range = taskViewRange("today", new Date("2026-12-01T16:00:00.000Z"), "Asia/Shanghai");
    expect(range?.startUtc.toISOString()).toBe("2026-12-01T16:00:00.000Z");
    expect(range?.endUtcExclusive.toISOString()).toBe("2026-12-02T16:00:00.000Z");
  });
});

describe("endOfLocalDayUtc", () => {
  it("UTC / 上海 / 跨午夜的具体值", () => {
    expect(endOfLocalDayUtc("2026-12-01", "UTC").toISOString()).toBe("2026-12-01T23:59:59.999Z");
    expect(endOfLocalDayUtc("2026-12-01", "Asia/Shanghai").toISOString()).toBe(
      "2026-12-01T15:59:59.999Z",
    );
  });

  it("非法日期抛 RangeError，不产出 Invalid Date", () => {
    expect(() => endOfLocalDayUtc("2026-02-30", "UTC")).toThrow(RangeError);
  });
});

describe("isTaskOverdue", () => {
  it("终态永不逾期，且严格小于 now", () => {
    expect(isTaskOverdue({ status: "DONE", dueAt: new Date("2020-01-01T00:00:00.000Z") }, new Date())).toBe(false);
    expect(isTaskOverdue({ status: "CANCELLED", dueAt: new Date("2020-01-01T00:00:00.000Z") }, new Date())).toBe(false);
    const now = new Date("2026-12-01T00:00:00.000Z");
    expect(isTaskOverdue({ status: "TODO", dueAt: now }, now)).toBe(false);
    expect(isTaskOverdue({ status: "TODO", dueAt: new Date(now.getTime() - 1) }, now)).toBe(true);
  });
});

describe("taskViewRange", () => {
  it("all 返回 null", () => {
    expect(taskViewRange("all", new Date(), "UTC")).toBeNull();
  });

  it("week 按 weekStartsOn=1 从周一零点到下周一零点（UTC）", () => {
    const range = taskViewRange("week", new Date("2026-12-02T12:00:00.000Z"), "UTC", 1);
    expect(range?.startUtc.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(range?.endUtcExclusive.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it("weekStartsOn=0 从周日开始", () => {
    const range = taskViewRange("week", new Date("2026-12-02T12:00:00.000Z"), "UTC", 0);
    expect(range?.startUtc.toISOString()).toBe("2026-11-29T00:00:00.000Z");
  });
});
