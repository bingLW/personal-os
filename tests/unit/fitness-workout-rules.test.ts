import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertSetOrders,
  isUniqueConstraintError,
  totalVolumeOf,
} from "@/modules/fitness/rules/workout";

/** Phase 2 T25：健身纯函数（组号校验 / 容量计算 / 唯一冲突判定）。 */
describe("assertSetOrders — 组号 1..100 且不重复", () => {
  it("合法组号（连续或不连续）通过", () => {
    expect(() => assertSetOrders([{ setOrder: 1 }, { setOrder: 2 }, { setOrder: 3 }])).not.toThrow();
    expect(() => assertSetOrders([{ setOrder: 5 }, { setOrder: 9 }])).not.toThrow();
    expect(() => assertSetOrders([])).not.toThrow();
  });

  it("重复组号抛 400，fieldErrors.sets 能定位到问题", () => {
    const error = (() => {
      try {
        assertSetOrders([{ setOrder: 1 }, { setOrder: 1 }]);
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(400);
    expect((error as AppError).code).toBe("VALIDATION_FAILED");
    const details = (error as AppError).details as { fieldErrors?: Record<string, string[]> };
    expect(details.fieldErrors?.sets?.some((message) => message.includes("重复"))).toBe(true);
  });

  it("越界 / 非整数组号抛 400", () => {
    expect(() => assertSetOrders([{ setOrder: 0 }])).toThrow(AppError);
    expect(() => assertSetOrders([{ setOrder: 101 }])).toThrow(AppError);
    expect(() => assertSetOrders([{ setOrder: 1.5 }])).toThrow(AppError);
  });
});

describe("totalVolumeOf — 仅力量训练计 Σ(weight × reps)", () => {
  it("力量训练累加，缺 weight 或 reps 的组跳过", () => {
    expect(
      totalVolumeOf("STRENGTH", [
        { weight: 60, reps: 5 },
        { weight: 70, reps: 5 },
        { weight: null, reps: 10 },
        { weight: 40, reps: null },
      ]),
    ).toBe(650);
  });

  it("非力量训练（有氧 / 骑行 / 自定义）恒为 0", () => {
    expect(totalVolumeOf("CARDIO", [{ weight: 100, reps: 10 }])).toBe(0);
    expect(totalVolumeOf("CYCLING", [{ weight: 100, reps: 10 }])).toBe(0);
    expect(totalVolumeOf("CUSTOM", [{ weight: 100, reps: 10 }])).toBe(0);
  });

  it("空集为 0", () => {
    expect(totalVolumeOf("STRENGTH", [])).toBe(0);
  });
});

describe("isUniqueConstraintError — 只认 P2002", () => {
  it("P2002 → true；其它 → false", () => {
    expect(isUniqueConstraintError({ code: "P2002" })).toBe(true);
    expect(isUniqueConstraintError({ code: "P2003" })).toBe(false);
    expect(isUniqueConstraintError(new Error("boom"))).toBe(false);
    expect(isUniqueConstraintError(null)).toBe(false);
  });
});
