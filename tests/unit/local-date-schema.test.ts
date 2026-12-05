import { describe, expect, it } from "vitest";
import { localDateRangeIsOrdered, localDateSchema } from "@/lib/schemas/common";
import { listTimelineQuerySchema } from "@/modules/timeline/schemas";

/**
 * `localDateSchema` 的两道校验与「区间先后」守卫。
 *
 * 起因是一个真问题：`2026-02-30` 这种"格式对、日子不存在"的日期以前能一路通过校验，
 * 到了服务层 `localDayRange` 才被 `Date` 静默滚成 `2026-03-02`——用户填的那一天
 * 从来没存在过，系统却给出了一个看起来正常的结果。
 *
 * 第二条要钉的是**错误条数**：同一字段冒出两条互相矛盾的错误，比只报一条更糟。
 */
describe("localDateSchema — 格式 + 日历有效性", () => {
  it("格式非法时只报一条错，不再叠加「日期不存在」", () => {
    for (const bad of ["2026-1-1", "2026/12/01", "20261201", "2026-12-01T00:00:00Z", ""]) {
      const result = localDateSchema.safeParse(bad);
      expect(result.success).toBe(false);
      const issues = result.success ? [] : result.error.issues;
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toContain("YYYY-MM-DD");
    }
  });

  it("格式对但日历上不存在的日期被拒（含非闰年 2 月 29 日）", () => {
    for (const bad of ["2026-02-30", "2025-02-29", "2026-13-01", "2026-00-10", "2026-04-31"]) {
      const result = localDateSchema.safeParse(bad);
      expect(result.success).toBe(false);
      const issues = result.success ? [] : result.error.issues;
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toContain("日期不存在");
    }
  });

  it("真日期都通过（含闰年 2 月 29 日与年末月末）", () => {
    for (const ok of ["2024-02-29", "2026-12-31", "2026-01-01", "2026-04-30", "1000-01-01"]) {
      expect(localDateSchema.safeParse(ok).success).toBe(true);
    }
  });

  it("年份 < 1000 判非法，且仍然只报一条（不会同时命中年份与日历两条）", () => {
    // `Date.UTC` 把 0–99 年重映射成 19xx，所以 0000/0012 由往返比对挡；
    // 100–999 不会被重映射，要靠年份下界挡——这类值在应用里只可能是少敲了一位
    for (const bad of ["0000-01-01", "0012-12-04", "0100-01-01", "0999-12-31"]) {
      const result = localDateSchema.safeParse(bad);
      expect(result.success).toBe(false);
      const issues = result.success ? [] : result.error.issues;
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toContain("年份超出范围");
    }
    expect(localDateSchema.safeParse("1000-01-01").success).toBe(true);
  });
});

describe("localDateRangeIsOrdered — 顺序判定守卫", () => {
  it("缺省任一端 → 通过；两端合法且有序 → 通过", () => {
    expect(localDateRangeIsOrdered({})).toBe(true);
    expect(localDateRangeIsOrdered({ fromLocalDate: "2026-12-01" })).toBe(true);
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "2026-12-01", toLocalDate: "2026-12-03" }),
    ).toBe(true);
    // 同一天也算有序（区间只有一天）
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "2026-12-03", toLocalDate: "2026-12-03" }),
    ).toBe(true);
  });

  it("两端合法但倒挂 → 不通过", () => {
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "2026-12-03", toLocalDate: "2026-12-01" }),
    ).toBe(false);
  });

  it("任一端日历非法 → 放行，把报错留给该字段自己（不拿假日期推先后）", () => {
    // 2026-02-30 比 2026-01-01 大，字符串比较会说"顺序没问题"；但它根本不是一天，
    // 所以这里也不该对"先后"表态
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "2026-02-30", toLocalDate: "2026-01-01" }),
    ).toBe(true);
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "2026-01-01", toLocalDate: "2026-02-30" }),
    ).toBe(true);
  });

  it("年份 < 1000 的端点同样算「不可用」，守卫不表态", () => {
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "0999-01-01", toLocalDate: "0001-01-01" }),
    ).toBe(true);
    expect(
      localDateRangeIsOrdered({ fromLocalDate: "0999-01-01", toLocalDate: "2026-01-01" }),
    ).toBe(true);
  });

  it("落到真实 query schema 上：坏日期只报字段错，不叠加顺序错", () => {
    const badDate = listTimelineQuerySchema.safeParse({
      fromLocalDate: "2026-02-30",
      toLocalDate: "2026-01-01",
    });
    expect(badDate.success).toBe(false);
    const issues = badDate.success ? [] : badDate.error.issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual(["fromLocalDate"]);
    expect(issues[0]?.message).toContain("日期不存在");

    const inverted = listTimelineQuerySchema.safeParse({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-01",
    });
    expect(inverted.success).toBe(false);
    const invertedIssues = inverted.success ? [] : inverted.error.issues;
    expect(invertedIssues).toHaveLength(1);
    expect(invertedIssues[0]?.path).toEqual(["toLocalDate"]);
    expect(invertedIssues[0]?.message).toBe("结束日期不能早于开始日期");

    // 两端年份都不可用：各自报一条字段错，且**不**出现第四条「结束日期不能早于开始日期」
    const badYears = listTimelineQuerySchema.safeParse({
      fromLocalDate: "0999-01-01",
      toLocalDate: "0001-01-01",
    });
    expect(badYears.success).toBe(false);
    const badYearIssues = badYears.success ? [] : badYears.error.issues;
    expect(badYearIssues).toHaveLength(2);
    expect(badYearIssues.map((issue) => issue.path[0]).sort()).toEqual([
      "fromLocalDate",
      "toLocalDate",
    ]);
    expect(badYearIssues.some((issue) => issue.message === "结束日期不能早于开始日期")).toBe(
      false,
    );
  });
});
