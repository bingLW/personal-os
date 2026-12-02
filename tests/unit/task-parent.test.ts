import { describe, expect, it } from "vitest";
import {
  checkTaskParent,
  type ParentCheckTask,
} from "@/modules/work/rules/task-parent";

/** phase1-design.md §4.3 全部 6 条向量。 */
function task(id: string, parentTaskId: string | null, archived = false): ParentCheckTask {
  return { id, parentTaskId, archivedAt: archived ? new Date("2026-01-01T00:00:00.000Z") : null };
}

function mapOf(...tasks: ParentCheckTask[]): ReadonlyMap<string, ParentCheckTask> {
  return new Map(tasks.map((item) => [item.id, item]));
}

describe("checkTaskParent", () => {
  it("新建顶级任务：parent=null，ok", () => {
    expect(checkTaskParent({ parentId: null, tasksById: mapOf() })).toEqual({ ok: true });
  });

  it("新建子任务：父是顶级任务，ok", () => {
    expect(
      checkTaskParent({ parentId: "P", tasksById: mapOf(task("P", null)) }),
    ).toEqual({ ok: true });
  });

  it("自引用 → SELF_PARENT", () => {
    expect(
      checkTaskParent({ taskId: "A", parentId: "A", tasksById: mapOf(task("A", null)) }),
    ).toEqual({ ok: false, code: "SELF_PARENT" });
  });

  it("父本身是子任务 → DEPTH_LIMIT（v0.1 只一层）", () => {
    expect(
      checkTaskParent({
        taskId: "B",
        parentId: "P",
        tasksById: mapOf(task("P", "X"), task("X", null)),
      }),
    ).toEqual({ ok: false, code: "DEPTH_LIMIT" });
  });

  it("父已归档 → PARENT_ARCHIVED", () => {
    expect(
      checkTaskParent({
        taskId: "B",
        parentId: "P",
        tasksById: mapOf(task("P", null, true)),
      }),
    ).toEqual({ ok: false, code: "PARENT_ARCHIVED" });
  });

  it("放宽深度后三代环 → CYCLE（纯函数保留任意深度环检测）", () => {
    // A.parent=B、B.parent=C，现在把 A.parent 改成 C → A→C→B→A 成环
    expect(
      checkTaskParent({
        taskId: "A",
        parentId: "C",
        depthCap: 3,
        tasksById: mapOf(task("B", "A"), task("C", "B"), task("A", "B")),
      }),
    ).toEqual({ ok: false, code: "CYCLE" });
  });

  it("不存在的父 → CYCLE（防御式拒绝悬挂引用，服务层会先转 NOT_FOUND）", () => {
    expect(
      checkTaskParent({ taskId: "B", parentId: "missing", tasksById: mapOf() }),
    ).toEqual({ ok: false, code: "CYCLE" });
  });
});
