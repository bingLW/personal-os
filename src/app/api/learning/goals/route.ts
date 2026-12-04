import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createLearningGoalSchema,
  listLearningGoalsQuerySchema,
} from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { learningGoalService } from "@/server/services/learning-goal-service";

/** GET /api/learning/goals — status / subject / q 筛选 + 分页，带 studyCount / totalMinutes。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listLearningGoalsQuerySchema.parse(
    searchParamsToObject(req.nextUrl.searchParams),
  );
  const result = await learningGoalService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/learning/goals — 新建目标（status 默认 NOT_STARTED）。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createLearningGoalSchema.parse(await readJsonBody(req));
  const created = await learningGoalService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
