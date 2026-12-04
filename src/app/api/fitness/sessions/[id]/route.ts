import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  fitnessIdParamSchema,
  updateWorkoutSessionSchema,
} from "@/modules/fitness/schemas";
import { createOwnerContext } from "@/server/services/context";
import { workoutService } from "@/server/services/workout-service";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/fitness/sessions/{id} — 详情（含按 setOrder 升序的动作组）。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = fitnessIdParamSchema.parse(await ctx.params);
  return ok(await workoutService.getById(id, owner.timezone, createOwnerContext(owner.timezone)));
});

/** PATCH /api/fitness/sessions/{id} — 改头部字段；`sets` 传入即整体替换。 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = fitnessIdParamSchema.parse(await ctx.params);
  const patch = updateWorkoutSessionSchema.parse(await readJsonBody(req));
  return ok(await workoutService.update(id, patch, createOwnerContext(owner.timezone)));
});

/** DELETE /api/fitness/sessions/{id} — 硬删除，动作组由外键级联清空。 */
export const DELETE = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = fitnessIdParamSchema.parse(await ctx.params);
  return ok(await workoutService.remove(id, createOwnerContext(owner.timezone)));
});
