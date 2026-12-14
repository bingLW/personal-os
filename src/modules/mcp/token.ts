import { createHmac, randomBytes } from "node:crypto";

/**
 * MCP Bearer Token 的生成与摘要（Phase B）。
 *
 * 复用会话 Token 的同一套模式（`src/server/auth/tokens.ts`）：
 * - 明文 = `pos_mcp_` + 32 bytes CSPRNG → base64url（43 字符，256 bit 熵）；
 * - 库里只存 `HMAC-SHA256(AUTH_SECRET, token)`——轮换 AUTH_SECRET 会使所有
 *   MCP Token 立即失效（与会话一致的特性，需写进部署文档）；
 * - `tokenPrefix` 是展示用前缀，**不包含**足以还原完整 Token 的信息。
 *
 * 注意：本模块被 `src/modules/mcp/`（纯逻辑层）引用，但依赖 `AUTH_SECRET`，
 * 因此只在服务端上下文调用（与 `server/auth/tokens.ts` 同等地位）。
 */

const TOKEN_PREFIX = "pos_mcp_";
/** 32 bytes → base64url（无 padding）= 43 字符，加前缀共 51 字符。 */
const TOKEN_RANDOM_BYTES = 32;
/** 完整明文长度（前缀 8 + 43）。 */
export const MCP_TOKEN_LENGTH = TOKEN_PREFIX.length + 43;
/** 列表展示用前缀长度：`pos_mcp_` + 4 字符随机段。 */
const PREFIX_DISPLAY_CHARS = 4;

/** 生成 MCP Token 明文。只在创建时返回一次，不写日志、不落库。 */
export function generateMcpToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(TOKEN_RANDOM_BYTES).toString("base64url")}`;
}

/** `HMAC-SHA256(AUTH_SECRET, token)` → hex，存 `McpApiToken.tokenHash`。 */
export function hashMcpToken(token: string, authSecret: string): string {
  return createHmac("sha256", authSecret).update(token, "utf8").digest("hex");
}

/** 从完整明文提取展示前缀：`pos_mcp_` + 前 4 个随机字符。 */
export function tokenPrefixOf(token: string): string {
  if (!token.startsWith(TOKEN_PREFIX)) {
    return TOKEN_PREFIX;
  }
  const randomPart = token.slice(TOKEN_PREFIX.length);
  return `${TOKEN_PREFIX}${randomPart.slice(0, PREFIX_DISPLAY_CHARS)}`;
}

/** 判断字符串是否符合 MCP Token 明文形态（长度 + 前缀 + base64url 字符集）。 */
export function isPlausibleMcpToken(value: string): boolean {
  if (value.length !== MCP_TOKEN_LENGTH || !value.startsWith(TOKEN_PREFIX)) {
    return false;
  }
  const randomPart = value.slice(TOKEN_PREFIX.length);
  return /^[A-Za-z0-9_-]{43}$/.test(randomPart);
}
