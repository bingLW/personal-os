/**
 * 任务状态迁移（phase1-design.md §4.1）。
 *
 * 零 IO / 零 Prisma / 零 Next 依赖，服务端与前端表单共用。
 * 前端引用不能替代服务端校验——唯一状态变更入口是 `taskService.transitionStatus()`。
 */
import { TASK_STATUSES, type TaskStatus } from "@/modules/work/enums";

export { TASK_STATUSES };
export type { TaskStatus };

export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  TODO: ["IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"],
  IN_PROGRESS: ["TODO", "BLOCKED", "DONE", "CANCELLED"],
  // 阻塞未解除不能直接完成，必须先回到 IN_PROGRESS
  BLOCKED: ["IN_PROGRESS", "CANCELLED"],
  // 显式重开
  DONE: ["TODO", "IN_PROGRESS"],
  // 显式恢复
  CANCELLED: ["TODO"],
};

export type TaskTransition = {
  status: TaskStatus;
  clearsCompletedAt: boolean;
  setsCompletedAt: boolean;
};

/**
 * 非法迁移与同状态迁移一律返回 `null`（避免无意义审计）。
 *
 * `completedAt` 规则：
 * - 进入 DONE：写 now
 * - 从 DONE 重开：清空（旧值留在 AuditEvent.beforeJson，历史不丢）
 * - 其它迁移：不动
 */
export function nextTaskStatus(current: TaskStatus, target: TaskStatus): TaskTransition | null {
  if (current === target) {
    return null;
  }
  if (!TASK_TRANSITIONS[current].includes(target)) {
    return null;
  }
  return {
    status: target,
    setsCompletedAt: target === "DONE",
    clearsCompletedAt: current === "DONE",
  };
}
