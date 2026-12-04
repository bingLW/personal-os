import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createExerciseSchema, listExercisesQuerySchema } from "@/modules/fitness/schemas";
import { createOwnerContext } from "@/server/services/context";
import { exerciseService } from "@/server/services/exercise-service";

/** GET /api/fitness/exercises — 动作库列表（名称搜索 + 分页）。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listExercisesQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await exerciseService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/fitness/exercises — 新建动作；同名 → 409。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createExerciseSchema.parse(await readJsonBody(req));
  const created = await exerciseService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
