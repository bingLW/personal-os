import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  diffLocalDays,
  ensureTimeZoneOption,
  formatInTimeZone,
  formatLocalDateHuman,
  formatLocalDateWeekday,
  isValidLocalDate,
  isValidTimeZone,
  listTimeZones,
  localDateToUtcMidnight,
  localDayRange,
  localMonthRange,
  localTimeToUtc,
  localWeekRange,
  nowUtc,
  toLocalDate,
  weekdayOf,
  type LocalDate,
} from "@/lib/dates";

const MS_PER_HOUR = 3_600_000;

function hoursBetween(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / MS_PER_HOUR;
}

/**
 * 把一串**逐小时**的 UTC 时刻按"本地日期"分桶。
 *
 * 用来验证 DST 切换日不会丢记录、也不会把同一条记录算进两天：
 * 每个时刻必须落进且只落进一个桶，桶大小之和必须等于时刻总数。
 */
function groupByLocalDate(
  startIso: string,
  hourCount: number,
  timeZone: string,
): Record<string, number> {
  const startMs = new Date(startIso).getTime();
  const buckets: Record<string, number> = {};

  for (let index = 0; index < hourCount; index += 1) {
    const instant = new Date(startMs + index * MS_PER_HOUR);
    const localDate = toLocalDate(instant, timeZone);
    buckets[localDate] = (buckets[localDate] ?? 0) + 1;
  }

  return buckets;
}

function totalOf(buckets: Record<string, number>): number {
  return Object.values(buckets).reduce((sum, value) => sum + value, 0);
}

describe("§6.4-1 toLocalDate 跨时区", () => {
  it("同一时刻在不同时区落在不同的「日期」上", () => {
    const instant = new Date("2026-12-01T16:30:00Z");

    expect(toLocalDate(instant, "Asia/Shanghai")).toBe("2026-12-02");
    expect(toLocalDate(instant, "UTC")).toBe("2026-12-01");
    expect(toLocalDate(instant, "America/New_York")).toBe("2026-12-01");
  });

  it("跨午夜：2026-03-28T23:30:00Z 在东八区已是次日，在纽约仍是当日", () => {
    const instant = new Date("2026-03-28T23:30:00Z");

    expect(toLocalDate(instant, "Asia/Shanghai")).toBe("2026-03-29");
    expect(toLocalDate(instant, "America/New_York")).toBe("2026-03-28");
    // 同一时刻在 UTC 下当然还是 28 日——这条用来钉住"不是 UTC 日期"的直觉
    expect(toLocalDate(instant, "UTC")).toBe("2026-03-28");
  });

  it("UTC 零点前后 1 分钟会被分到相邻两天（东八区）", () => {
    expect(toLocalDate(new Date("2026-11-30T15:59:00Z"), "Asia/Shanghai")).toBe("2026-11-30");
    expect(toLocalDate(new Date("2026-11-30T16:00:00Z"), "Asia/Shanghai")).toBe("2026-12-01");
  });
});

describe("§6.4-2 localDayRange 是半开区间", () => {
  it("Asia/Shanghai 的 2026-12-01 是 [11-30T16:00Z, 12-01T16:00Z)", () => {
    const range = localDayRange("2026-12-01", "Asia/Shanghai");

    expect(range.startUtc.toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(range.endUtcExclusive.toISOString()).toBe("2026-12-01T16:00:00.000Z");
    expect(hoursBetween(range.startUtc, range.endUtcExclusive)).toBe(24);
  });

  it("结束边界是次日零点，不是 23:59:59.999", () => {
    const range = localDayRange("2026-12-01", "Asia/Shanghai");

    expect(range.endUtcExclusive.getUTCMilliseconds()).toBe(0);
    expect(range.endUtcExclusive.getUTCSeconds()).toBe(0);
    expect(range.endUtcExclusive.getUTCMinutes()).toBe(0);
    expect(range.endUtcExclusive.getUTCHours()).toBe(16);
  });

  it("相邻两天的区间首尾相接：既无空隙也不重叠", () => {
    const day1 = localDayRange("2026-12-01", "Asia/Shanghai");
    const day2 = localDayRange("2026-12-02", "Asia/Shanghai");

    expect(day1.endUtcExclusive.getTime()).toBe(day2.startUtc.getTime());
  });
});

describe("§6.4-3 DST 跨越日", () => {
  it("America/New_York 2026-03-08 只有 23 小时", () => {
    const range = localDayRange("2026-03-08", "America/New_York");

    expect(range.startUtc.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(range.endUtcExclusive.toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(hoursBetween(range.startUtc, range.endUtcExclusive)).toBe(23);
  });

  it("Europe/London 2026-03-29 春季拨快：只有 23 小时", () => {
    const range = localDayRange("2026-03-29", "Europe/London");

    expect(range.startUtc.toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(range.endUtcExclusive.toISOString()).toBe("2026-03-29T23:00:00.000Z");
    expect(hoursBetween(range.startUtc, range.endUtcExclusive)).toBe(23);
  });

  it("Europe/London 2026-10-25 秋季拨慢：有 25 小时", () => {
    const range = localDayRange("2026-10-25", "Europe/London");

    expect(range.startUtc.toISOString()).toBe("2026-10-24T23:00:00.000Z");
    expect(range.endUtcExclusive.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect(hoursBetween(range.startUtc, range.endUtcExclusive)).toBe(25);
  });

  it("伦敦春季切换日前后三天首尾相接，无空隙无重叠", () => {
    const before = localDayRange("2026-03-28", "Europe/London");
    const dstDay = localDayRange("2026-03-29", "Europe/London");
    const after = localDayRange("2026-03-30", "Europe/London");

    expect(before.endUtcExclusive.getTime()).toBe(dstDay.startUtc.getTime());
    expect(dstDay.endUtcExclusive.getTime()).toBe(after.startUtc.getTime());
  });

  it("伦敦春季切换日按 localDate 分组：记录不重复、不丢失", () => {
    // 2026-03-28T00:00Z 起逐小时共 72 个时刻
    const buckets = groupByLocalDate("2026-03-28T00:00:00Z", 72, "Europe/London");

    // 3-29 只有 23 小时，所以只装得下 23 个整点；差额被 3-28 / 3-30 各 24 小时吸收，
    // 最后一个时刻（3-30T23:00Z）已属于 3-31 本地零点。
    expect(buckets["2026-03-28"]).toBe(24);
    expect(buckets["2026-03-29"]).toBe(23);
    expect(buckets["2026-03-30"]).toBe(24);
    expect(buckets["2026-03-31"]).toBe(1);

    // 不丢失：分桶总数 === 输入时刻总数
    expect(totalOf(buckets)).toBe(72);
    // 不重复：只出现 4 个桶，没有把同一时刻拆到两个日期
    expect(Object.keys(buckets)).toHaveLength(4);
  });

  it("伦敦秋季切换日按 localDate 分组：重复的那一小时只算一天", () => {
    const buckets = groupByLocalDate("2026-10-24T00:00:00Z", 72, "Europe/London");

    expect(buckets["2026-10-24"]).toBe(23);
    expect(buckets["2026-10-25"]).toBe(25);
    expect(buckets["2026-10-26"]).toBe(24);

    expect(totalOf(buckets)).toBe(72);
    expect(Object.keys(buckets)).toHaveLength(3);
  });

  it("被跳过的墙上时间（01:00）仍落在当天，不会跑到前一天", () => {
    const instant = localTimeToUtc("2026-03-29", 1, "Europe/London");
    const range = localDayRange("2026-03-29", "Europe/London");

    expect(toLocalDate(instant, "Europe/London")).toBe("2026-03-29");
    expect(instant.getTime()).toBeGreaterThanOrEqual(range.startUtc.getTime());
    expect(instant.getTime()).toBeLessThan(range.endUtcExclusive.getTime());
  });

  it("被重复的墙上时间（01:00）解析结果落在当天区间内", () => {
    const instant = localTimeToUtc("2026-10-25", 1, "Europe/London");
    const range = localDayRange("2026-10-25", "Europe/London");

    expect(toLocalDate(instant, "Europe/London")).toBe("2026-10-25");
    expect(instant.getTime()).toBeGreaterThanOrEqual(range.startUtc.getTime());
    expect(instant.getTime()).toBeLessThan(range.endUtcExclusive.getTime());
  });

  it("addLocalDays 不受 DST 影响：切换日 +1 天仍是次日", () => {
    expect(addLocalDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addLocalDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(addLocalDays("2026-03-08", 1)).toBe("2026-03-09");
  });
});

describe("§6.4-4 localWeekRange 的周起始日", () => {
  // 2026-12-02 是星期三
  const anchor: LocalDate = "2026-12-02";

  it("weekStartsOn=1 时周首日是周一", () => {
    const week = localWeekRange(anchor, "Asia/Shanghai", 1);

    expect(week.startLocalDate).toBe("2026-11-30");
    expect(week.endLocalDate).toBe("2026-12-06");
    expect(weekdayOf(week.startLocalDate)).toBe(1);
    expect(week.startUtc.toISOString()).toBe("2026-11-29T16:00:00.000Z");
    expect(week.endUtcExclusive.toISOString()).toBe("2026-12-06T16:00:00.000Z");
  });

  it("weekStartsOn=0 时周首日是周日", () => {
    const week = localWeekRange(anchor, "Asia/Shanghai", 0);

    expect(week.startLocalDate).toBe("2026-11-29");
    expect(week.endLocalDate).toBe("2026-12-05");
    expect(weekdayOf(week.startLocalDate)).toBe(0);
    expect(week.startUtc.toISOString()).toBe("2026-11-28T16:00:00.000Z");
    expect(week.endUtcExclusive.toISOString()).toBe("2026-12-05T16:00:00.000Z");
  });

  it("两种起始日得到不同的周首日，且都包含锚点日期", () => {
    const mondayFirst = localWeekRange(anchor, "UTC", 1);
    const sundayFirst = localWeekRange(anchor, "UTC", 0);

    expect(mondayFirst.startLocalDate).not.toBe(sundayFirst.startLocalDate);
    expect(diffLocalDays(anchor, mondayFirst.startLocalDate)).toBe(2);
    expect(diffLocalDays(anchor, sundayFirst.startLocalDate)).toBe(3);
  });

  it("默认按周一（不传第三个参数）", () => {
    expect(localWeekRange(anchor, "UTC").startLocalDate).toBe("2026-11-30");
  });

  it("跨 DST 的那一周是 167 小时而不是 168 小时", () => {
    const week = localWeekRange("2026-03-29", "Europe/London", 1);

    expect(week.startLocalDate).toBe("2026-03-23");
    expect(week.endLocalDate).toBe("2026-03-29");
    expect(hoursBetween(week.startUtc, week.endUtcExclusive)).toBe(167);
  });
});

describe("§6.4-5 addLocalDays / diffLocalDays 跨月跨年", () => {
  it("跨年", () => {
    expect(addLocalDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addLocalDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addLocalDays("2026-12-31", 0)).toBe("2026-12-31");
  });

  it("跨月（含小月与闰年二月）", () => {
    expect(addLocalDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addLocalDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addLocalDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addLocalDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addLocalDays("2026-04-30", 1)).toBe("2026-05-01");
  });

  it("跨月跨年的大跨度", () => {
    expect(addLocalDays("2026-01-01", 365)).toBe("2027-01-01");
    expect(addLocalDays("2026-12-15", 30)).toBe("2027-01-14");
  });

  it("diffLocalDays 有符号且与加法互逆", () => {
    expect(diffLocalDays("2027-01-01", "2026-12-31")).toBe(1);
    expect(diffLocalDays("2026-12-31", "2027-01-01")).toBe(-1);
    expect(diffLocalDays("2026-12-01", "2026-12-01")).toBe(0);
    expect(diffLocalDays("2027-01-01", "2026-01-01")).toBe(365);

    for (const offset of [-400, -31, -1, 0, 1, 31, 400]) {
      const shifted = addLocalDays("2026-06-15", offset);
      expect(diffLocalDays(shifted, "2026-06-15")).toBe(offset);
    }
  });

  it("isValidLocalDate 拒绝不存在的日期", () => {
    expect(isValidLocalDate("2026-12-01")).toBe(true);
    expect(isValidLocalDate("2028-02-29")).toBe(true);
    expect(isValidLocalDate("2026-02-29")).toBe(false);
    expect(isValidLocalDate("2026-02-30")).toBe(false);
    expect(isValidLocalDate("2026-13-01")).toBe(false);
    expect(isValidLocalDate("2026-1-1")).toBe(false);
    expect(isValidLocalDate("2026/12/01")).toBe(false);
    expect(isValidLocalDate("")).toBe(false);
  });

  it("weekdayOf 与 localDateToUtcMidnight 不依赖本机时区", () => {
    expect(weekdayOf("2026-12-01")).toBe(2);
    expect(weekdayOf("2026-12-06")).toBe(0);
    expect(new Date(localDateToUtcMidnight("2026-12-01")).toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
  });
});

describe("§6.4-6 isValidTimeZone / 时区选项", () => {
  it("合法 IANA 时区返回 true，编造的名字返回 false", () => {
    expect(isValidTimeZone("Asia/Shanghai")).toBe(true);
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("   ")).toBe(false);
    expect(isValidTimeZone("Asia")).toBe(false);
  });

  it("listTimeZones 覆盖全部系统时区并补上 UTC", () => {
    const zones = listTimeZones();

    expect(zones.length).toBeGreaterThan(300);
    expect(zones).toContain("UTC");
    expect(zones).toContain("Asia/Shanghai");
    expect(new Set(zones).size).toBe(zones.length);
  });

  it("ensureTimeZoneOption 保证当前值一定在候选中", () => {
    expect(ensureTimeZoneOption(["UTC", "Asia/Shanghai"], "Asia/Shanghai")).toEqual([
      "UTC",
      "Asia/Shanghai",
    ]);
    expect(ensureTimeZoneOption(["UTC"], "Mars/Base")).toEqual(["Mars/Base", "UTC"]);
    // 不修改入参
    const source = ["UTC"];
    ensureTimeZoneOption(source, "Mars/Base");
    expect(source).toEqual(["UTC"]);
  });
});

describe("补充：localMonthRange 与格式化", () => {
  it("自然月边界（平年 / 闰年二月）", () => {
    const feb = localMonthRange("2026-02-15", "UTC");
    expect(feb.startLocalDate).toBe("2026-02-01");
    expect(feb.endLocalDate).toBe("2026-02-28");
    expect(feb.startUtc.toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(feb.endUtcExclusive.toISOString()).toBe("2026-03-01T00:00:00.000Z");

    const leapFeb = localMonthRange("2028-02-15", "UTC");
    expect(leapFeb.endLocalDate).toBe("2028-02-29");

    const december = localMonthRange("2026-12-31", "UTC");
    expect(december.endLocalDate).toBe("2026-12-31");
    expect(december.endUtcExclusive.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("formatLocalDateHuman / formatLocalDateWeekday 输出人类可读文案", () => {
    expect(formatLocalDateHuman("2026-12-01", "zh-CN")).toBe("2026年12月1日");
    expect(formatLocalDateHuman("2026-12-01", "en-US")).toBe("December 1, 2026");
    expect(formatLocalDateWeekday("2026-12-01", "zh-CN")).toBe("星期二");
    expect(formatLocalDateWeekday("2026-12-01", "en-US")).toBe("Tuesday");
  });

  it("formatInTimeZone 按目标时区格式化时刻", () => {
    const instant = new Date("2026-12-01T16:30:00Z");
    const options: Intl.DateTimeFormatOptions = {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    };

    expect(formatInTimeZone(instant, "Asia/Shanghai", options)).toBe("00:30");
    expect(formatInTimeZone(instant, "UTC", options)).toBe("16:30");
  });

  it("nowUtc 返回当前时刻（不早于调用前、不晚于调用后）", () => {
    const before = Date.now();
    const value = nowUtc();
    const after = Date.now();

    expect(value).toBeInstanceOf(Date);
    expect(value.getTime()).toBeGreaterThanOrEqual(before);
    expect(value.getTime()).toBeLessThanOrEqual(after);
  });
});
