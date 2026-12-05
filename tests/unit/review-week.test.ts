import { describe, expect, it } from "vitest";
import { addLocalDays, localWeekRange } from "@/lib/dates";
import {
  isWeekStart,
  normalizeWeekStartsOn,
  shiftWeekStart,
  WEEKDAY_LABELS,
  WEEK_LENGTH_DAYS,
  weekEndLocalDate,
  weekStartLocalDate,
} from "@/modules/review/rules/week";

/**
 * 周键纯函数（phase2-design.md §3.4 / §9「周界计算」风险）。
 *
 * 只测纯函数、不连库。周复盘的 `weekStartLocalDate` 是主键，
 * 一旦"哪一天算周首日"错了，两周的数据会记到同一行或同一周的数据被拆成两行，
 * 而且不会报错 —— 所以这里把 0/1 两种起点、跨月、跨年、闰年、与
 * `localWeekRange()` 的一致性全部钉住。
 */

const TIME_ZONE = "Asia/Shanghai";

describe("weekStartLocalDate — 周首日", () => {
  it("weekStartsOn=1 得周一、=0 得周日", () => {
    // 2026-12-03 是周四
    expect(weekStartLocalDate("2026-12-03", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-12-03", 0)).toBe("2026-11-29");
    expect(weekEndLocalDate("2026-11-30")).toBe("2026-12-06");
    expect(weekEndLocalDate("2026-11-29")).toBe("2026-12-05");
  });

  it("周首日本身不再往前退（offset=0）", () => {
    expect(weekStartLocalDate("2026-11-30", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-11-29", 0)).toBe("2026-11-29");
    // 周六 / 周日两个极端：周日(0) 在 weekStartsOn=1 时要退 6 天
    expect(weekStartLocalDate("2026-12-06", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-12-05", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-12-05", 0)).toBe("2026-11-29");
  });

  it("其它起点（周三 / 周六）也自洽", () => {
    // 2026-12-03 是周四
    expect(weekStartLocalDate("2026-12-03", 3)).toBe("2026-12-02");
    expect(weekStartLocalDate("2026-12-03", 6)).toBe("2026-11-28");
    expect(weekEndLocalDate("2026-11-28")).toBe("2026-12-04");
  });
});

describe("weekStartLocalDate — 跨月与跨年", () => {
  it("跨月：周首日可以落在上个月", () => {
    expect(weekStartLocalDate("2026-12-01", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-12-06", 1)).toBe("2026-11-30");
    expect(weekStartLocalDate("2026-12-07", 1)).toBe("2026-12-07");
    expect(weekStartLocalDate("2026-11-30", 0)).toBe("2026-11-29");
    // 月末反向：2026-11-01 是周日，weekStartsOn=1 时要退到 10-26
    expect(weekStartLocalDate("2026-11-01", 1)).toBe("2026-10-26");
  });

  it("跨年：2026-12-31 那一周跨到 2027-01-03", () => {
    expect(weekStartLocalDate("2026-12-31", 1)).toBe("2026-12-28");
    expect(weekEndLocalDate("2026-12-28")).toBe("2027-01-03");
    expect(weekStartLocalDate("2027-01-01", 1)).toBe("2026-12-28");
    expect(weekStartLocalDate("2027-01-03", 1)).toBe("2026-12-28");
    expect(weekStartLocalDate("2027-01-04", 1)).toBe("2027-01-04");

    expect(weekStartLocalDate("2027-01-01", 0)).toBe("2026-12-27");
    expect(weekEndLocalDate("2026-12-27")).toBe("2027-01-02");
  });

  it("闰年 2 月末不产生 02-30 这类假日期", () => {
    // 2028-02-29 是周二
    expect(weekStartLocalDate("2028-02-29", 1)).toBe("2028-02-28");
    expect(weekEndLocalDate("2028-02-28")).toBe("2028-03-05");
    expect(weekStartLocalDate("2028-03-01", 0)).toBe("2028-02-27");
  });
});

describe("周键与 localWeekRange 必须一致", () => {
  it("同一批日期 × 0/1 两种起点，周首日与周末日完全对齐", () => {
    const dates = [
      "2026-10-26",
      "2026-11-01",
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-03",
      "2026-12-06",
      "2026-12-07",
      "2026-12-31",
      "2027-01-01",
      "2027-01-04",
      "2027-02-28",
      "2028-02-29",
    ];
    for (const date of dates) {
      for (const weekStartsOn of [0, 1] as const) {
        const expected = localWeekRange(date, TIME_ZONE, weekStartsOn);
        expect(weekStartLocalDate(date, weekStartsOn)).toBe(expected.startLocalDate);
        expect(weekEndLocalDate(expected.startLocalDate)).toBe(expected.endLocalDate);
      }
    }
  });

  it("一周恒 7 天，且这 7 天都归到同一个周首日", () => {
    const weekStart = "2026-11-30";
    expect(WEEK_LENGTH_DAYS).toBe(7);
    for (let offset = 0; offset < WEEK_LENGTH_DAYS; offset += 1) {
      const day = addLocalDays(weekStart, offset);
      expect(weekStartLocalDate(day, 1)).toBe(weekStart);
    }
    expect(weekEndLocalDate(weekStart)).toBe("2026-12-06");
    // 第 8 天已经属于下一周
    expect(weekStartLocalDate(addLocalDays(weekStart, WEEK_LENGTH_DAYS), 1)).toBe("2026-12-07");
  });
});

describe("isWeekStart / shiftWeekStart / normalizeWeekStartsOn", () => {
  it("isWeekStart 只认真正的周首日", () => {
    expect(isWeekStart("2026-11-30", 1)).toBe(true);
    expect(isWeekStart("2026-12-03", 1)).toBe(false);
    expect(isWeekStart("2026-11-29", 0)).toBe(true);
    expect(isWeekStart("2026-11-29", 1)).toBe(false);
  });

  it("shiftWeekStart 按整周平移，跨年也对", () => {
    expect(shiftWeekStart("2026-12-28", -1)).toBe("2026-12-21");
    expect(shiftWeekStart("2026-12-28", 1)).toBe("2027-01-04");
    expect(shiftWeekStart("2026-12-28", 0)).toBe("2026-12-28");
    expect(shiftWeekStart("2027-01-04", -2)).toBe("2026-12-21");
  });

  it("normalizeWeekStartsOn 把脏数据退回项目默认（周一）", () => {
    expect(normalizeWeekStartsOn(0)).toBe(0);
    expect(normalizeWeekStartsOn(1)).toBe(1);
    expect(normalizeWeekStartsOn(6)).toBe(6);
    expect(normalizeWeekStartsOn(7)).toBe(1);
    expect(normalizeWeekStartsOn(-1)).toBe(1);
    expect(normalizeWeekStartsOn(undefined)).toBe(1);
    expect(normalizeWeekStartsOn(null)).toBe(1);
    expect(WEEKDAY_LABELS[0]).toBe("周日");
    expect(WEEKDAY_LABELS[1]).toBe("周一");
  });
});
