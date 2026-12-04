import { AppError } from "@/lib/errors/app-error";
import { LEARNING_GOAL_STATUSES, type LearningGoalStatus } from "../schemas";

/**
 * 学习目标状态机（phase2-design.md §2.1 / §3.2 / T27）。
 *
 * 零 IO / 零 Prisma，纯函数，便于单测。允许的迁移：
 * - `NOT_STARTED → IN_PROGRESS | PAUSED | ARCHIVED`
 * - `IN_PROGRESS → PAUSED | DONE | ARCHIVED`
 * - `PAUSED → IN_PROGRESS | ARCHIVED`
 * - `DONE → ARCHIVED`
 * - `ARCHIVED` 为终态
 *
 * **同状态迁移视为非法**（返回 false / 抛 400）：否则会写出一条毫无意义的审计，
 * 也会让"刷审计"成为可能。
 */
export { LEARNING_GOAL_STATUSES };
export type { LearningGoalStatus };

export const GOAL_STATUS_TRANSITIONS: Record<LearningGoalStatus, readonly LearningGoalStatus[]> = {
  NOT_STARTED: ["IN_PROGRESS", "PAUSED", "ARCHIVED"],
  IN_PROGRESS: ["PAUSED", "DONE", "ARCHIVED"],
  PAUSED: ["IN_PROGRESS", "ARCHIVED"],
  DONE: ["ARCHIVED"],
  // 终态：不允许再迁出
  ARCHIVED: [],
};

/** 是否为合法迁移；同状态与非法迁移都返回 false。 */
export function canTransition(from: LearningGoalStatus, to: LearningGoalStatus): boolean {
  if (from === to) {
    return false;
  }
  return GOAL_STATUS_TRANSITIONS[from].includes(to);
}

/** 校验迁移，非法即抛 400 `VALIDATION_FAILED`（details 带 from / to / field）。 */
export function assertTransition(from: LearningGoalStatus, to: LearningGoalStatus): void {
  if (from === to) {
    throw AppError.validation(`目标已是「${to}」状态，无需重复变更`, {
      field: "status",
      from,
      to,
    });
  }
  if (!GOAL_STATUS_TRANSITIONS[from].includes(to)) {
    throw AppError.validation(`不能从「${from}」迁移到「${to}」`, {
      field: "status",
      from,
      to,
    });
  }
}
