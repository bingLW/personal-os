import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { diaryAnalysisGenerateInputSchema } from "@/modules/diary/schemas";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createOwnerContext } from "@/server/services/context";

/** POST /api/diary/analysis/generate — 校验 hash 后调用模型，只写 DiaryAnalysisRun。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = diaryAnalysisGenerateInputSchema.parse(await readJsonBody(req));
  const service = createDiaryAnalysisService();
  const result = await service.generate(input, createOwnerContext(owner.timezone), {
    weekStartsOn: owner.weekStartsOn,
  });
  return ok(result, { status: 201 });
});
