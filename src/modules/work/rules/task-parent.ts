/**
 * 父子关系与防循环（phase1-design.md §4.3）。
 *
 * 零 IO 纯函数。v0.1 `depthCap` 默认 1：只允许一层子任务。
 * 即使以后放宽深度，也用祖先遍历阻止任意深度的环。
 */
export type ParentCheckResult =
  | { ok: true }
  | { ok: false; code: "SELF_PARENT" | "CYCLE" | "DEPTH_LIMIT" | "PARENT_ARCHIVED" };

export type ParentCheckTask = {
  id: string;
  parentTaskId: string | null;
  archivedAt: Date | null;
};

export type CheckTaskParentInput = {
  /** 新建时省略。 */
  taskId?: string;
  parentId: string | null;
  tasksById: ReadonlyMap<string, ParentCheckTask>;
  /** 默认 1；v0.1 不允许改。 */
  depthCap?: number;
};

export function checkTaskParent(input: CheckTaskParentInput): ParentCheckResult {
  const { taskId, parentId, tasksById } = input;
  const depthCap = input.depthCap ?? 1;

  if (parentId === null) {
    return { ok: true };
  }
  if (taskId !== undefined && parentId === taskId) {
    return { ok: false, code: "SELF_PARENT" };
  }

  const parent = tasksById.get(parentId);
  // 父不存在由 service 转成 NOT_FOUND；纯函数保守地拒绝悬挂引用
  if (parent === undefined) {
    return { ok: false, code: "CYCLE" };
  }
  if (parent.archivedAt !== null) {
    return { ok: false, code: "PARENT_ARCHIVED" };
  }

  // 沿祖先链向上走：既算父的深度，也检测环
  const visited = new Set<string>([parentId]);
  let cursor: string | null = parent.parentTaskId;
  let parentDepth = 0;

  while (cursor !== null) {
    if (visited.has(cursor) || (taskId !== undefined && cursor === taskId)) {
      return { ok: false, code: "CYCLE" };
    }
    visited.add(cursor);
    const ancestor = tasksById.get(cursor);
    if (ancestor === undefined) {
      return { ok: false, code: "CYCLE" };
    }
    parentDepth += 1;
    cursor = ancestor.parentTaskId;
  }

  if (parentDepth + 1 > depthCap) {
    return { ok: false, code: "DEPTH_LIMIT" };
  }
  return { ok: true };
}
