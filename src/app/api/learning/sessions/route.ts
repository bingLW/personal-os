import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createStudySessionSchema,
  listStudySessionsQuerySchema,
} from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { studySessionService } from "@/server/services/study-session-service";

/** GET /api/learning/sessions — goalId / 日期区间 / 分页筛选。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listStudySessionsQuerySchema.parse(
    searchParamsToObject(req.nextUrl.searchParams),
  );
  const result = await studySessionService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/learning/sessions — 记一条学习；goalId 不存在 → 400 字段错误。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createStudySessionSchema.parse(await readJsonBody(req));
  const created = await studySessionService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
