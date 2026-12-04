import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  GOAL_STATUS_TRANSITIONS,
  assertTransition,
  canTransition,
  type LearningGoalStatus,
} from "@/modules/learning/rules/goal-status";

/** Phase 2 T27：学习目标状态机（纯函数）。 */
const VALID_TRANSITIONS: readonly [LearningGoalStatus, LearningGoalStatus][] = [
  ["NOT_STARTED", "IN_PROGRESS"],
  ["NOT_STARTED", "PAUSED"],
  ["NOT_STARTED", "ARCHIVED"],
  ["IN_PROGRESS", "PAUSED"],
  ["IN_PROGRESS", "DONE"],
  ["IN_PROGRESS", "ARCHIVED"],
  ["PAUSED", "IN_PROGRESS"],
  ["PAUSED", "ARCHIVED"],
  ["DONE", "ARCHIVED"],
];

const INVALID_TRANSITIONS: readonly [LearningGoalStatus, LearningGoalStatus][] = [
  ["NOT_STARTED", "DONE"],
  ["PAUSED", "DONE"],
  ["DONE", "IN_PROGRESS"],
  ["DONE", "NOT_STARTED"],
  ["DONE", "PAUSED"],
  ["ARCHIVED", "IN_PROGRESS"],
  ["ARCHIVED", "NOT_STARTED"],
];

describe("canTransition / assertTransition — 合法迁移", () => {
  it("九条合法迁移全部通过且不抛错", () => {
    for (const [from, to] of VALID_TRANSITIONS) {
      expect(canTransition(from, to), `${from} → ${to}`).toBe(true);
      expect(() => assertTransition(from, to), `${from} → ${to}`).not.toThrow();
    }
  });

  it("ARCHIVED 是终态，没有任何出边", () => {
    expect(GOAL_STATUS_TRANSITIONS.ARCHIVED).toHaveLength(0);
  });
});

describe("canTransition / assertTransition — 非法与同状态", () => {
  it("七条非法迁移返回 false 且抛 400", () => {
    for (const [from, to] of INVALID_TRANSITIONS) {
      expect(canTransition(from, to), `${from} → ${to}`).toBe(false);
      const error = (() => {
        try {
          assertTransition(from, to);
          return null;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(400);
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
    }
  });

  it("同状态迁移一律非法且抛 400（防止刷审计）", () => {
    for (const status of Object.keys(GOAL_STATUS_TRANSITIONS) as LearningGoalStatus[]) {
      expect(canTransition(status, status), `${status} → ${status}`).toBe(false);
      expect(() => assertTransition(status, status)).toThrow(AppError);
    }
  });

  it("错误 details 带 from / to / field，便于前端逐字段展示", () => {
    const error = (() => {
      try {
        assertTransition("DONE", "IN_PROGRESS");
        return null;
      } catch (caught) {
        return caught;
      }
    })();
    const details = (error as AppError).details as {
      field?: string;
      from?: string;
      to?: string;
    };
    expect(details).toEqual({ field: "status", from: "DONE", to: "IN_PROGRESS" });
  });
});
