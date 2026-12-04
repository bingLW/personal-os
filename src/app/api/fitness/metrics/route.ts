import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createBodyMetricSchema, listBodyMetricsQuerySchema } from "@/modules/fitness/schemas";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createOwnerContext } from "@/server/services/context";

/** GET /api/fitness/metrics — 指标类型 / 日期区间 / 分页筛选。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listBodyMetricsQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await bodyMetricService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/fitness/metrics — 记录一条身体指标。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createBodyMetricSchema.parse(await readJsonBody(req));
  const created = await bodyMetricService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
