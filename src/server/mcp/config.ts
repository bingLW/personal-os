import "server-only";
import { serverEnv } from "@/lib/env";
import {
  MCP_ERROR_MESSAGES,
  MCP_ERROR_STATUS,
  type McpErrorCode,
} from "@/modules/mcp/error-codes";

/**
 * MCP 服务配置（Phase C）。
 *
 * - `MCP_SERVER_ENABLED` 默认 false：关闭态是**固定行为**——`/api/mcp` 返回
 *   503 + `MCP_DISABLED`，不暴露任何协议能力；
 * - `MCP_ALLOWED_ORIGINS` 是精确 Origin allowlist（逗号分隔、无通配符）：
 *   留空 = 只允许"无 Origin 或与 Host 同源"的请求，拒绝一切跨源浏览器请求。
 */

export type McpServerConfig = {
  enabled: boolean;
  /** 精确匹配的 Origin 列表（已去空白、丢弃空项与通配符）。 */
  allowedOrigins: string[];
};

export function mcpConfigFromEnv(): McpServerConfig {
  const raw = serverEnv.MCP_ALLOWED_ORIGINS;
  const allowedOrigins =
    raw === ""
      ? []
      : raw
          .split(",")
          .map((value) => value.trim())
          .filter((value) => value !== "" && !value.includes("*"));
  return {
    enabled: serverEnv.MCP_SERVER_ENABLED === "true",
    allowedOrigins,
  };
}

/** MCP 层 HTTP 错误响应：`{ code, message }`，文案来自 error-codes 模块。 */
export function mcpHttpError(code: McpErrorCode, message?: string): Response {
  const body = JSON.stringify({
    code,
    message: message ?? MCP_ERROR_MESSAGES[code],
  });
  return new Response(body, {
    status: MCP_ERROR_STATUS[code],
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/** 简化调用：disabled 固定响应。 */
export function mcpDisabledResponse(): Response {
  return mcpHttpError("MCP_DISABLED", "MCP 服务未启用（MCP_SERVER_ENABLED != true）");
}

/** 请求体超限：413（PRD §10 建议 1 MiB）。 */
export function mcpBodyTooLargeResponse(limitBytes: number): Response {
  return new Response(
    JSON.stringify({
      code: "INVALID_ARGUMENT",
      message: `请求体超过上限 ${Math.floor(limitBytes / 1024)} KiB`,
    }),
    { status: 413, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}
