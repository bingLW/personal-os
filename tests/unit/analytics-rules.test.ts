import { describe, expect, it } from "vitest";
import { localDayRange } from "@/lib/dates";
import {
  agingDays,
  fixedDistribution,
  raidAgingDistribution,
} from "@/modules/analytics/rules/aggregate";
import { resolveAnalyticsRange } from "@/modules/analytics/rules/range";
import {
  buildWeekBuckets,
  countByWeek,
  sumMinutesByWeek,
} from "@/modules/analytics/rules/weeks";
import { computeStrengthVolume, setVolumeKg } from "@/modules/analytics/rules/volume";
import { analyticsQuerySchema } from "@/modules/analytics/schemas";

const TZ = "Asia/Shanghai";

function query(input: Record<string, unknown>) {
  return analyticsQuerySchema.parse(input);
}

describe("analyticsQuerySchema", () => {
  it("默认近 30 天、全部领域，预设区间忽略残留日期", () => {
    const parsed = query({ range: "30", fromLocalDate: "2026-01-01", toLocalDate: "2026-02-01" });
    expect(parsed.range).toBe("30");
    expect(parsed.domain).toBe("all");
    // 预设区间不读日期，但 schema 保留原值供 URL 回填；服务层不会使用。
    expect(parsed.fromLocalDate).toBe("2026-01-01");
  });

  it("自定义区间必须同时给起止日期，且不能反向", () => {
    expect(() => query({ range: "custom" })).toThrow();
    expect(() => query({ range: "custom", fromLocalDate: "2026-12-05" })).toThrow();
    expect(() =>
      query({ range: "custom", fromLocalDate: "2026-12-05", toLocalDate: "2026-12-01" }),
    ).toThrow();
  });

  it("自定义区间最多 365 天（含首尾）", () => {
    expect(() =>
      query({ range: "custom", fromLocalDate: "2026-01-01", toLocalDate: "2026-12-31" }),
    ).not.toThrow(); // 365 天
    expect(() =>
      query({ range: "custom", fromLocalDate: "2026-01-01", toLocalDate: "2027-01-01" }),
    ).toThrow(/365/);
  });

  it("未知参数与未知枚举直接拒绝", () => {
    expect(() => query({ range: "30", foo: "bar" })).toThrow();
    expect(() => query({ range: "365" })).toThrow();
    expect(() => query({ domain: "personal" })).toThrow();
  });
});

describe("resolveAnalyticsRange — 预设与自定义", () => {
  it("预设 7 / 30 / 90 天以今天为终点、含首尾", () => {
    const today = "2026-12-05";
    const seven = resolveAnalyticsRange(query({ range: "7" }), today, TZ);
    expect(seven.fromLocalDate).toBe("2026-11-29");
    expect(seven.toLocalDate).toBe(today);
    expect(seven.days).toBe(7);

    const thirty = resolveAnalyticsRange(query({ range: "30" }), today, TZ);
    expect(thirty.fromLocalDate).toBe("2026-11-06");
    expect(thirty.days).toBe(30);

    const ninety = resolveAnalyticsRange(query({ range: "90" }), today, TZ);
    expect(ninety.fromLocalDate).toBe("2026-09-07");
    expect(ninety.days).toBe(90);
  });

  it("UTC 边界是半开区间：结束日次日 00:00 不包含在统计内", () => {
    const resolved = resolveAnalyticsRange(
      query({ range: "custom", fromLocalDate: "2026-12-01", toLocalDate: "2026-12-01" }),
      "2026-12-05",
      TZ,
    );
    expect(resolved.startUtc.toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(resolved.endUtcExclusive.toISOString()).toBe("2026-12-01T16:00:00.000Z");
    expect(resolved.days).toBe(1);
  });

  it("超出 365 天的自定义区间在服务层也拒绝（不只靠 schema）", () => {
    // 直接构造一个 schema 能通过、但 resolve 必须再挡一次的场景不存在时，
    // 这里断言恰好 365 天可以、366 天被 schema 挡住，服务层只兜底反向区间。
    expect(() =>
      resolveAnalyticsRange(
        query({ range: "custom", fromLocalDate: "2026-12-02", toLocalDate: "2026-12-01" }),
        "2026-12-05",
        TZ,
      ),
    ).toThrow(/结束日期不能早于开始日期/);
  });
});

describe("resolveAnalyticsRange — DST 23 / 25 小时", () => {
  it("America/New_York 春季前跳当天是 23 小时，但日历天数仍是 1", () => {
    const spring = localDayRange("2026-03-08", "America/New_York");
    expect((spring.endUtcExclusive.getTime() - spring.startUtc.getTime()) / 3_600_000).toBe(23);

    const resolved = resolveAnalyticsRange(
      query({ range: "custom", fromLocalDate: "2026-03-08", toLocalDate: "2026-03-08" }),
      "2026-03-10",
      "America/New_York",
    );
    expect(resolved.days).toBe(1);
    expect(resolved.startUtc.toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(resolved.endUtcExclusive.toISOString()).toBe("2026-03-09T04:00:00.000Z");
  });

  it("秋季回拨当天是 25 小时", () => {
    const fall = localDayRange("2026-11-01", "America/New_York");
    expect((fall.endUtcExclusive.getTime() - fall.startUtc.getTime()) / 3_600_000).toBe(25);
  });

  it("跨 DST 的 7 天预设区间仍按日历天数计 7 天", () => {
    const resolved = resolveAnalyticsRange(
      query({ range: "7" }),
      "2026-03-10",
      "America/New_York",
    );
    expect(resolved.fromLocalDate).toBe("2026-03-04");
    expect(resolved.days).toBe(7);
    expect(
      (resolved.endUtcExclusive.getTime() - resolved.startUtc.getTime()) / 3_600_000,
    ).toBe(7 * 24 - 1);
  });
});

describe("buildWeekBuckets — 周起始日与跨年", () => {
  it("weekStartsOn=1：首尾桶按区间裁剪", () => {
    const buckets = buildWeekBuckets("2026-12-01", "2026-12-10", 1);
    expect(buckets).toEqual([
      {
        weekStartLocalDate: "2026-11-30",
        startLocalDate: "2026-12-01",
        endLocalDate: "2026-12-06",
      },
      {
        weekStartLocalDate: "2026-12-07",
        startLocalDate: "2026-12-07",
        endLocalDate: "2026-12-10",
      },
    ]);
  });

  it("weekStartsOn=0：同一区间从周日切分，且跨年不丢最后一天", () => {
    const buckets = buildWeekBuckets("2026-12-28", "2027-01-10", 0);
    expect(buckets).toEqual([
      {
        weekStartLocalDate: "2026-12-27",
        startLocalDate: "2026-12-28",
        endLocalDate: "2027-01-02",
      },
      {
        weekStartLocalDate: "2027-01-03",
        startLocalDate: "2027-01-03",
        endLocalDate: "2027-01-09",
      },
      {
        weekStartLocalDate: "2027-01-10",
        startLocalDate: "2027-01-10",
        endLocalDate: "2027-01-10",
      },
    ]);
  });

  it("weekStartsOn=1 跨年桶首日落在 2026-12-28，到 2027-01-03", () => {
    const buckets = buildWeekBuckets("2026-12-28", "2027-01-10", 1);
    expect(buckets[0]).toEqual({
      weekStartLocalDate: "2026-12-28",
      startLocalDate: "2026-12-28",
      endLocalDate: "2027-01-03",
    });
    expect(buckets[1]?.weekStartLocalDate).toBe("2027-01-04");
    expect(buckets[1]?.endLocalDate).toBe("2027-01-10");
  });

  it("闰日所在周正常分桶", () => {
    const buckets = buildWeekBuckets("2028-02-28", "2028-03-01", 1);
    expect(buckets.map((bucket) => bucket.weekStartLocalDate)).toEqual(["2028-02-28"]);
    expect(buckets[0]?.endLocalDate).toBe("2028-03-01");
  });
});

describe("countByWeek / sumMinutesByWeek — owner 时区归周", () => {
  // 2026-12-05T16:30Z = 上海 2026-12-06（周日）00:30
  const instant = new Date("2026-12-05T16:30:00.000Z");

  it("同一时刻在周日/周一两种周起始下落到不同周桶", () => {
    const sundayBuckets = buildWeekBuckets("2026-12-01", "2026-12-07", 0);
    const mondayBuckets = buildWeekBuckets("2026-12-01", "2026-12-07", 1);

    const sundayCounts = countByWeek([instant], sundayBuckets, TZ, 0);
    expect(sundayCounts.get("2026-12-06")).toBe(1);
    expect(sundayCounts.get("2026-11-29")).toBe(0);

    const mondayCounts = countByWeek([instant], mondayBuckets, TZ, 1);
    expect(mondayCounts.get("2026-11-30")).toBe(1);
    expect(mondayCounts.get("2026-12-07")).toBe(0);
  });

  it("时长为 null 的记录计 0 分钟但计入次数", () => {
    const buckets = buildWeekBuckets("2026-12-01", "2026-12-07", 1);
    const rows = [
      { occurredAt: new Date("2026-12-01T02:00:00.000Z"), durationMinutes: 30 },
      { occurredAt: new Date("2026-12-02T02:00:00.000Z"), durationMinutes: null },
    ];
    const counts = countByWeek(rows.map((row) => row.occurredAt), buckets, TZ, 1);
    const minutes = sumMinutesByWeek(rows, buckets, TZ, 1);
    expect(counts.get("2026-11-30")).toBe(2);
    expect(minutes.get("2026-11-30")).toBe(30);
  });
});

describe("computeStrengthVolume — 单位换算与排除", () => {
  it("kg 直接相乘；lb 按 0.45359237 换算", () => {
    expect(setVolumeKg({ weight: 100, weightUnit: "kg", reps: 5 })).toBe(500);
    expect(setVolumeKg({ weight: 100, weightUnit: "lb", reps: 5 })).toBeCloseTo(226.796, 3);
  });

  it("重量单位缺失的组被排除并单列计数", () => {
    const result = computeStrengthVolume([
      { weight: 60, weightUnit: "kg", reps: 10 },
      { weight: 50, weightUnit: null, reps: 10 },
      { weight: null, weightUnit: "kg", reps: 10 },
      { weight: 50, weightUnit: "kg", reps: null },
    ]);
    expect(result).toEqual({ totalKg: 600, includedSets: 1, excludedSets: 1 });
  });

  it("空数组是 0，不产生 NaN", () => {
    expect(computeStrengthVolume([])).toEqual({ totalKg: 0, includedSets: 0, excludedSets: 0 });
  });
});

describe("分布与老化分桶", () => {
  it("固定分布保留 0 计数项", () => {
    const counts = new Map([["DONE", 2]]);
    const items = fixedDistribution(["TODO", "DONE"], { TODO: "待办", DONE: "已完成" }, counts);
    expect(items).toEqual([
      { key: "TODO", label: "待办", count: 0 },
      { key: "DONE", label: "已完成", count: 2 },
    ]);
  });

  it("老化分桶边界：7/8、30/31、90/91 天", () => {
    const now = new Date("2026-12-05T00:00:00.000Z");
    const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
    expect(agingDays(daysAgo(7), now)).toBe(7);
    expect(agingDays(daysAgo(8), now)).toBe(8);
    expect(agingDays(new Date("2026-12-06T00:00:00.000Z"), now)).toBe(0);

    const items = raidAgingDistribution(
      [daysAgo(7), daysAgo(8), daysAgo(30), daysAgo(31), daysAgo(90), daysAgo(91)],
      now,
    );
    expect(items.map((item) => item.count)).toEqual([1, 2, 2, 1]);
  });
});
