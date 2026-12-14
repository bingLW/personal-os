import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { mcpTokenIdParamSchema } from "@/modules/mcp/schemas";
import { createOwnerContext } from "@/server/services/context";
import { mcpTokenService } from "@/server/services/mcp-token-service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * `DELETE /api/settings/mcp-tokens/{id}` — 软撤销。
 *
 * 撤销立即生效（下一次 authenticate 即失败）；二次确认由 UI 的确认对话框负责，
 * 服务端只做不可逆的那一步。不存在 → 404，已撤销 → 409。
 */
export const DELETE = withOwner<RouteContext>(async ({ ctx, owner }) => {
  const { id } = mcpTokenIdParamSchema.parse(await ctx.params);
  const token = await mcpTokenService.revoke(id, createOwnerContext(owner.timezone));
  return ok({ token });
});
