import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  updateWorkLogSchema,
  workLogIdParamSchema,
} from "@/modules/work/schemas/work-log";
import { createOwnerContext } from "@/server/services/context";
import { workLogService } from "@/server/services/work-log-service";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = workLogIdParamSchema.parse(await ctx.params);
  return ok(await workLogService.getById(id, createOwnerContext(owner.timezone)));
});

/** PATCH /api/work-logs/{id} — 不接受 sourceCaptureId，来源原文只读。 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = workLogIdParamSchema.parse(await ctx.params);
  const patch = updateWorkLogSchema.parse(await readJsonBody(req));
  return ok(await workLogService.update(id, patch, createOwnerContext(owner.timezone)));
});
