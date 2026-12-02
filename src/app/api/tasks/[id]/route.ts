import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { taskIdParamSchema, updateTaskSchema } from "@/modules/work/schemas/task";
import { createOwnerContext } from "@/server/services/context";
import { taskService } from "@/server/services/task-service";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/tasks/{id} — 详情（含直接子任务）。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = taskIdParamSchema.parse(await ctx.params);
  const detail = await taskService.getById(id, createOwnerContext(owner.timezone));
  return ok(detail);
});

/**
 * PATCH /api/tasks/{id} — 局部更新。
 *
 * schema 里刻意没有 `status`：状态只能通过 `/status` 迁移，传了就是 400。
 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = taskIdParamSchema.parse(await ctx.params);
  const patch = updateTaskSchema.parse(await readJsonBody(req));
  const updated = await taskService.update(id, patch, createOwnerContext(owner.timezone));
  return ok(updated);
});
