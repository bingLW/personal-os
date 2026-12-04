import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  learningGoalIdParamSchema,
  updateLearningGoalSchema,
} from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { learningGoalService } from "@/server/services/learning-goal-service";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/learning/goals/{id} — 目标详情（含累计统计）。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = learningGoalIdParamSchema.parse(await ctx.params);
  return ok(await learningGoalService.getById(id, createOwnerContext(owner.timezone)));
});

/** PATCH /api/learning/goals/{id} — 改字段；不接受 status（状态走 /status）。 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = learningGoalIdParamSchema.parse(await ctx.params);
  const patch = updateLearningGoalSchema.parse(await readJsonBody(req));
  return ok(await learningGoalService.update(id, patch, createOwnerContext(owner.timezone)));
});
