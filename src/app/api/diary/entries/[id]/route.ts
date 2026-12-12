import { AppError } from "@/lib/errors/app-error";
import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { idParamSchema } from "@/modules/work/schemas/common";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { createOwnerContext } from "@/server/services/context";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/diary/entries/[id] — 单条详情（含正文与 Memos 链接）。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = idParamSchema.parse(await ctx.params);
  const service = createDiaryQueryService();
  const entry = await service.getEntry(id, createOwnerContext(owner.timezone));
  if (entry === null) {
    throw AppError.notFound("日记不存在或已删除");
  }
  return ok(entry);
});
