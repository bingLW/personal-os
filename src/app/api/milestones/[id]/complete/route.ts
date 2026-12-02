import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  completeMilestoneSchema,
  milestoneIdParamSchema,
} from "@/modules/work/schemas/milestone";
import { createOwnerContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";

type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/milestones/{id}/complete — 只写 completedAt + status=ACHIEVED。 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = milestoneIdParamSchema.parse(await ctx.params);
  const input = completeMilestoneSchema.parse(await readJsonBody(req));
  return ok(
    await milestoneService.complete(id, input, createOwnerContext(owner.timezone)),
  );
});
