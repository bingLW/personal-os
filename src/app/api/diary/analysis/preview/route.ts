import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { diaryAnalysisPreviewInputSchema } from "@/modules/diary/schemas";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

/** POST /api/diary/analysis/preview — 构建脱敏上下文并返回 hash；不调用模型。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = diaryAnalysisPreviewInputSchema.parse(await readJsonBody(req));
  const service = createDiaryAnalysisService();
  const preview = await service.preview(input, createOwnerContext(owner.timezone), {
    weekStartsOn: owner.weekStartsOn,
  });
  return ok(preview);
});
