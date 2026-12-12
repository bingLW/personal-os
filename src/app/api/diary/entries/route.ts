import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { diaryEntriesQuerySchema } from "@/modules/diary/schemas";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { createOwnerContext } from "@/server/services/context";

/** GET /api/diary/entries — 日期/标签/关键词筛选 + 游标分页。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = diaryEntriesQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const service = createDiaryQueryService();
  const result = await service.listEntries(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: { nextCursor: result.nextCursor } });
});
