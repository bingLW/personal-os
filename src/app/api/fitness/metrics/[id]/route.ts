import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { fitnessIdParamSchema } from "@/modules/fitness/schemas";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createOwnerContext } from "@/server/services/context";

type RouteContext = { params: Promise<{ id: string }> };

/** DELETE /api/fitness/metrics/{id} — 硬删除一条指标。 */
export const DELETE = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = fitnessIdParamSchema.parse(await ctx.params);
  return ok(await bodyMetricService.remove(id, createOwnerContext(owner.timezone)));
});
