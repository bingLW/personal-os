import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import {
  captureIdParamSchema,
  updateCaptureSchema,
} from "@/modules/capture/schemas";
import { createOwnerContext } from "@/server/services/context";
import { captureService } from "@/server/services/capture-service";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = captureIdParamSchema.parse(await ctx.params);
  return ok(await captureService.getById(id, owner.timezone, createOwnerContext(owner.timezone)));
});

/** PATCH /api/captures/{id} — 编辑 / 归档；不接受 clientCaptureId 与 occurredAt。 */
export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = captureIdParamSchema.parse(await ctx.params);
  const patch = updateCaptureSchema.parse(await readJsonBody(req));
  return ok(await captureService.update(id, patch, createOwnerContext(owner.timezone)));
});
