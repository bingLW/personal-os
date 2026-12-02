import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  milestoneIdParamSchema,
  updateMilestoneSchema,
} from "@/modules/work/schemas/milestone";
import { createOwnerContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = milestoneIdParamSchema.parse(await ctx.params);
  return ok(await milestoneService.getById(id, createOwnerContext(owner.timezone)));
});

/**
 * PATCH /api/milestones/{id} — 只接受 plannedAt / forecastAt 等非终态字段。
 * completedAt 与 status 只能通过 /complete 写入。
 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = milestoneIdParamSchema.parse(await ctx.params);
  const patch = updateMilestoneSchema.parse(await readJsonBody(req));
  return ok(await milestoneService.update(id, patch, createOwnerContext(owner.timezone)));
});
