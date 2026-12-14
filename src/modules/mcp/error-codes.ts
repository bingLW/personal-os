/**
 * MCP 层错误码（PRD §12）。
 *
 * 独立于 Web 的 `ERROR_CODES`（`src/lib/errors/error-codes.ts`）——那是封闭清单
 * 且有契约测试守着，MCP 不碰它。这里只覆盖 Token / 协议 / 工具层错误；
 * 审计与 HTTP 响应都引用本模块的稳定字符串。
 */

export const MCP_ERROR_CODES = [
  "MCP_DISABLED",
  "UNAUTHENTICATED",
  "TOKEN_EXPIRED",
  "TOKEN_REVOKED",
  "FORBIDDEN_SCOPE",
  "INVALID_ARGUMENT",
  "RANGE_TOO_LARGE",
  "NOT_FOUND",
  "SOURCE_DISABLED",
  "RATE_LIMITED",
  "TOOL_TIMEOUT",
  "INTERNAL_ERROR",
] as const;

export type McpErrorCode = (typeof MCP_ERROR_CODES)[number];

/** MCP 错误码 → HTTP 状态（管理路由与协议端点共用）。 */
export const MCP_ERROR_STATUS: Record<McpErrorCode, number> = {
  MCP_DISABLED: 503,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  TOKEN_REVOKED: 401,
  FORBIDDEN_SCOPE: 403,
  INVALID_ARGUMENT: 400,
  RANGE_TOO_LARGE: 400,
  NOT_FOUND: 404,
  SOURCE_DISABLED: 503,
  RATE_LIMITED: 429,
  TOOL_TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

/** MCP 错误码 → 用户可读文案（不含内部细节）。 */
export const MCP_ERROR_MESSAGES: Record<McpErrorCode, string> = {
  MCP_DISABLED: "MCP 服务未启用",
  UNAUTHENTICATED: "缺少或无效的 Token",
  TOKEN_EXPIRED: "Token 已过期",
  TOKEN_REVOKED: "Token 已撤销",
  FORBIDDEN_SCOPE: "缺少所需的访问范围",
  INVALID_ARGUMENT: "入参校验失败",
  RANGE_TOO_LARGE: "查询区间超过限制",
  NOT_FOUND: "记录不存在或不可访问",
  SOURCE_DISABLED: "对应模块或数据源已关闭",
  RATE_LIMITED: "请求过于频繁",
  TOOL_TIMEOUT: "工具执行超时",
  INTERNAL_ERROR: "服务器内部错误",
};

export type McpError = {
  code: McpErrorCode;
  message: string;
};

export function mcpError(code: McpErrorCode, message?: string): McpError {
  return { code, message: message ?? MCP_ERROR_MESSAGES[code] };
}
