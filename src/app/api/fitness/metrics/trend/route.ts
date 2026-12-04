import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { trendQuerySchema } from "@/modules/fitness/schemas";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createOwnerContext } from "@/server/services/context";

/**
 * GET /api/fitness/metrics/trend?metricType=WEIGHT
 *
 * 返回该指标按 `measuredAt` 升序的趋势点 `[{ localDate, value }]`，给原生 SVG 折线用。
 * 静态段 `trend` 优先于 `[id]` 动态段匹配，因此 DELETE 不会误入本路由。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const { metricType } = trendQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const points = await bodyMetricService.trend(metricType, createOwnerContext(owner.timezone));
  return ok(points);
});
