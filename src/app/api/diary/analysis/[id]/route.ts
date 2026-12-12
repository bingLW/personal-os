import { AppError } from "@/lib/errors/app-error";
import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { idParamSchema } from "@/modules/work/schemas/common";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/diary/analysis/[id] — 单次分析报告。 */
export const GET = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = idParamSchema.parse(await ctx.params);
  const service = createDiaryAnalysisService();
  const run = await service.get(id, createOwnerContext(owner.timezone));
  if (run === null) {
    throw AppError.notFound("分析记录不存在");
  }
  return ok(run);
});
