import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { diaryAnalysisListQuerySchema } from "@/modules/diary/schemas";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

/** GET /api/diary/analysis — 历史分析列表。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = diaryAnalysisListQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const service = createDiaryAnalysisService();
  const result = await service.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: { nextCursor: result.nextCursor } });
});
