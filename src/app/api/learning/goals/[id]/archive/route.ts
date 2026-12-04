import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { learningGoalIdParamSchema } from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { learningGoalService } from "@/server/services/learning-goal-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/learning/goals/{id}/archive — 归档（D7：只归档，不硬删）。
 * 重复归档幂等，不重复写审计。
 */
export const POST = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = learningGoalIdParamSchema.parse(await ctx.params);
  return ok(await learningGoalService.archive(id, createOwnerContext(owner.timezone)));
});
