import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  studySessionIdParamSchema,
  updateStudySessionSchema,
} from "@/modules/learning/schemas";
import { createOwnerContext } from "@/server/services/context";
import { studySessionService } from "@/server/services/study-session-service";

type RouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/learning/sessions/{id} — 改内容 / 时长 / 日期 / 归属。 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = studySessionIdParamSchema.parse(await ctx.params);
  const patch = updateStudySessionSchema.parse(await readJsonBody(req));
  return ok(await studySessionService.update(id, patch, createOwnerContext(owner.timezone)));
});

/** DELETE /api/learning/sessions/{id} — 硬删除一条学习记录。 */
export const DELETE = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = studySessionIdParamSchema.parse(await ctx.params);
  return ok(await studySessionService.remove(id, createOwnerContext(owner.timezone)));
});
