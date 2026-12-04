import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createWorkoutSessionSchema,
  listWorkoutSessionsQuerySchema,
} from "@/modules/fitness/schemas";
import { createOwnerContext } from "@/server/services/context";
import { workoutService } from "@/server/services/workout-service";

/** GET /api/fitness/sessions — 类型 / 日期区间 / 分页筛选。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listWorkoutSessionsQuerySchema.parse(
    searchParamsToObject(req.nextUrl.searchParams),
  );
  const result = await workoutService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/fitness/sessions — 新建训练（会话 + N 条动作组，单事务）。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createWorkoutSessionSchema.parse(await readJsonBody(req));
  const created = await workoutService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
