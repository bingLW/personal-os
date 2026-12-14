import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { createMcpTokenInputSchema } from "@/modules/mcp/schemas";
import { createOwnerContext } from "@/server/services/context";
import { mcpTokenService } from "@/server/services/mcp-token-service";

/**
 * `GET /api/settings/mcp-tokens` — Token 列表（无明文、无 hash）。
 *
 * GET 不做同源校验，但必须登录（`withOwner`）。
 */
export const GET = withOwner(async ({ owner }) => {
  const tokens = await mcpTokenService.list(createOwnerContext(owner.timezone));
  return ok({ tokens });
});

/**
 * `POST /api/settings/mcp-tokens` — 创建 Token。
 *
 * - 请求体经 `createMcpTokenInputSchema`（strict）校验，非法字段直接 400；
 * - 响应里的 `secret` 是完整明文**唯一一次**出现；客户端必须当场保存。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createMcpTokenInputSchema.parse(await readJsonBody(req));
  const result = await mcpTokenService.create(input, createOwnerContext(owner.timezone));
  return ok(result, { status: 201 });
});
