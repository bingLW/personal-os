import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { aiGenerateInputSchema } from "@/modules/ai/schemas";
import { aiService } from "@/server/ai/service";
import { createOwnerContext } from "@/server/services/context";

/**
 * POST /api/ai/generate — 调用 Provider 生成建议/草稿/风险提示。
 *
 * 必须带 `confirm: true` 与预览返回的 `contextHash`；上下文有变化 → 409。
 * 模型输出只写 `suggestionJson` / `aiDraft`，业务事实字段一律不动（P4-D7/D9）。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = aiGenerateInputSchema.parse(await readJsonBody(req));
  const result = await aiService.generate(input, createOwnerContext(owner.timezone), {
    weekStartsOn: owner.weekStartsOn,
    signal: req.signal,
  });
  return ok(result);
});
