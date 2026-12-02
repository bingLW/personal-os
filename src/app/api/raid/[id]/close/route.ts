import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { closeRaidSchema, raidIdParamSchema } from "@/modules/work/schemas/raid";
import { createOwnerContext } from "@/server/services/context";
import { raidService } from "@/server/services/raid-service";

type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/raid/{id}/close — closureNote 必填，否则 400。 */
export const POST = withOwner<RouteContext>(async ({ req, ctx, owner }) => {
  const { id } = raidIdParamSchema.parse(await ctx.params);
  const input = closeRaidSchema.parse(await readJsonBody(req));
  return ok(await raidService.close(id, input, createOwnerContext(owner.timezone)));
});
