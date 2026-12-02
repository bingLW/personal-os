import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { taskIdParamSchema, transitionStatusSchema } from "@/modules/work/schemas/task";
import { createOwnerContext } from "@/server/services/context";
import { taskService } from "@/server/services/task-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/tasks/{id}/status — 唯一状态变更入口。
 *
 * 非法迁移（含 BLOCKED → DONE、同状态迁移）→ 400 VALIDATION_FAILED；
 * 合法迁移由 service 写 completedAt、审计与 ActivityEvent。
 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = taskIdParamSchema.parse(await ctx.params);
  const input = transitionStatusSchema.parse(await readJsonBody(req));
  const updated = await taskService.transitionStatus(
    id,
    input,
    createOwnerContext(owner.timezone),
  );
  return ok(updated);
});
