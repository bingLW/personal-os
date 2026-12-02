import { describe, expect, it } from "vitest";
import { nextTaskStatus, TASK_TRANSITIONS, type TaskStatus } from "@/modules/work/rules/task-status";

/** phase1-design.md §4.1 全部 10 条迁移向量。 */
const VECTORS: readonly {
  current: TaskStatus;
  target: TaskStatus;
  allowed: boolean;
  completedAt: "unchanged" | "clear" | "set";
}[] = [
  { current: "TODO", target: "IN_PROGRESS", allowed: true, completedAt: "unchanged" },
  { current: "TODO", target: "DONE", allowed: true, completedAt: "set" },
  { current: "IN_PROGRESS", target: "DONE", allowed: true, completedAt: "set" },
  { current: "BLOCKED", target: "DONE", allowed: false, completedAt: "unchanged" },
  { current: "BLOCKED", target: "IN_PROGRESS", allowed: true, completedAt: "unchanged" },
  { current: "DONE", target: "TODO", allowed: true, completedAt: "clear" },
  { current: "DONE", target: "IN_PROGRESS", allowed: true, completedAt: "clear" },
  { current: "DONE", target: "DONE", allowed: false, completedAt: "unchanged" },
  { current: "CANCELLED", target: "TODO", allowed: true, completedAt: "unchanged" },
  { current: "TODO", target: "TODO", allowed: false, completedAt: "unchanged" },
];

describe("nextTaskStatus", () => {
  it.each(VECTORS)("$current → $target", ({ current, target, allowed, completedAt }) => {
    const result = nextTaskStatus(current, target);
    if (!allowed) {
      expect(result).toBeNull();
      return;
    }
    expect(result?.status).toBe(target);
    expect(result?.setsCompletedAt).toBe(completedAt === "set");
    expect(result?.clearsCompletedAt).toBe(completedAt === "clear");
  });

  it("BLOCKED 只能到 IN_PROGRESS / CANCELLED，不能直接完成", () => {
    expect(TASK_TRANSITIONS.BLOCKED).toEqual(["IN_PROGRESS", "CANCELLED"]);
    expect(nextTaskStatus("BLOCKED", "DONE")).toBeNull();
    expect(nextTaskStatus("BLOCKED", "TODO")).toBeNull();
  });

  it("重开一定清空 completedAt；进入 DONE 一定写 now", () => {
    expect(nextTaskStatus("DONE", "TODO")?.clearsCompletedAt).toBe(true);
    expect(nextTaskStatus("DONE", "TODO")?.setsCompletedAt).toBe(false);
    expect(nextTaskStatus("TODO", "DONE")?.setsCompletedAt).toBe(true);
    expect(nextTaskStatus("TODO", "DONE")?.clearsCompletedAt).toBe(false);
  });

  it("CANCELLED → IN_PROGRESS 非法，必须先恢复到 TODO", () => {
    expect(nextTaskStatus("CANCELLED", "IN_PROGRESS")).toBeNull();
  });
});
