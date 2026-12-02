import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { taskIdParamSchema } from "@/modules/work/schemas/task";
import { createOwnerContext } from "@/server/services/context";
import { taskService } from "@/server/services/task-service";

type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/tasks/{id}/archive — 软归档（空 body；不物理删除）。 */
export const POST = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = taskIdParamSchema.parse(await ctx.params);
  const archived = await taskService.archive(id, createOwnerContext(owner.timezone));
  return ok(archived);
});
