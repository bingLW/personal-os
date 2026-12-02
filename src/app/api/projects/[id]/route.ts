import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { projectIdParamSchema, updateProjectSchema } from "@/modules/work/schemas/project";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/** Next 16 的动态段参数是 Promise，必须 await。 */
type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/projects/{id} — 详情 + 五类子实体的计数与最近 5 条。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = projectIdParamSchema.parse(await ctx.params);
  const detail = await projectService.getById(id, createOwnerContext(owner.timezone));
  return ok(detail);
});

/**
 * PATCH /api/projects/{id} — 局部更新。
 *
 * `status` 变化（含经此接口写 ARCHIVED）写 `PROJECT_STATUS_CHANGED` 审计；
 * 写 ARCHIVED 同时补 `archivedAt` 并写 `PROJECT_ARCHIVED` 审计。
 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = projectIdParamSchema.parse(await ctx.params);
  const patch = updateProjectSchema.parse(await readJsonBody(req));
  const updated = await projectService.update(id, patch, createOwnerContext(owner.timezone));
  return ok(updated);
});
