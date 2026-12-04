import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  duplicateWorkoutSessionSchema,
  fitnessIdParamSchema,
} from "@/modules/fitness/schemas";
import { createOwnerContext } from "@/server/services/context";
import { workoutService } from "@/server/services/workout-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/fitness/sessions/{id}/duplicate — 复制历史训练到指定日期。
 * 新会话 id 不同、组数与快照原样带过来，原会话不动。
 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = fitnessIdParamSchema.parse(await ctx.params);
  const { occurredLocalDate } = duplicateWorkoutSessionSchema.parse(await readJsonBody(req));
  const created = await workoutService.duplicate(
    id,
    occurredLocalDate,
    createOwnerContext(owner.timezone),
  );
  return ok(created, { status: 201 });
});
