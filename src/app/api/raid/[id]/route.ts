import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { raidIdParamSchema, updateRaidSchema } from "@/modules/work/schemas/raid";
import { createOwnerContext } from "@/server/services/context";
import { raidService } from "@/server/services/raid-service";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = raidIdParamSchema.parse(await ctx.params);
  return ok(await raidService.getById(id, createOwnerContext(owner.timezone)));
});

export const PATCH = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = raidIdParamSchema.parse(await ctx.params);
  const patch = updateRaidSchema.parse(await readJsonBody(req));
  return ok(await raidService.update(id, patch, createOwnerContext(owner.timezone)));
});
