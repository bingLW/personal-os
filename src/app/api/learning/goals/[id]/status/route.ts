import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  changeLearningGoalStatusSchema,
  learningGoalIdParamSchema,
} from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { learningGoalService } from "@/server/services/learning-goal-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/learning/goals/{id}/status — 唯一状态变更入口。
 * 同状态 / 非法迁移 → 400，且不写审计。
 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = learningGoalIdParamSchema.parse(await ctx.params);
  const input = changeLearningGoalStatusSchema.parse(await readJsonBody(req));
  return ok(await learningGoalService.changeStatus(id, input, createOwnerContext(owner.timezone)));
});
