import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { aiPreviewInputSchema } from "@/modules/ai/schemas";
import { aiService } from "@/server/ai/service";
import { createOwnerContext } from "@/server/services/context";

/**
 * POST /api/ai/preview — 返回将要发送给 AI 的完整上下文（已脱敏）与 hash。
 *
 * 预览不调用 Provider；生成时必须回传同一 `contextHash`（P4-D4）。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = aiPreviewInputSchema.parse(await readJsonBody(req));
  const result = await aiService.preview(input, createOwnerContext(owner.timezone), {
    weekStartsOn: owner.weekStartsOn,
  });
  return ok(result);
});
