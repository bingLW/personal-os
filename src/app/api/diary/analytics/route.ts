import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { diaryAnalyticsQuerySchema } from "@/modules/diary/schemas";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { createOwnerContext } from "@/server/services/context";

/** GET /api/diary/analytics — 默认最近 90 天的确定性统计（无 AI 推断）。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = diaryAnalyticsQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const service = createDiaryQueryService();
  const result = await service.getAnalytics(query, createOwnerContext(owner.timezone));
  return ok(result);
});
