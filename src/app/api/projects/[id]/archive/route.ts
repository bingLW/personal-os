import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { projectIdParamSchema } from "@/modules/work/schemas/project";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/** Next 16 的动态段参数是 Promise，必须 await。 */
type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/projects/{id}/archive — 归档（不级联、不物理删除）。
 *
 * 契约是**空 body**：这里刻意不调 `readJsonBody`，前端 `postJson(path, {})` 或
 * 完全不传 body 都能工作。重复归档幂等。
 */
export const POST = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = projectIdParamSchema.parse(await ctx.params);
  const archived = await projectService.archive(id, createOwnerContext(owner.timezone));
  return ok(archived);
});
