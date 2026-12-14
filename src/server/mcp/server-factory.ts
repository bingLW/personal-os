import "server-only";
import {
  McpServer,
  createMcpHandler,
  type AuthInfo,
  type McpHttpHandler,
} from "@modelcontextprotocol/server";
import type { PrismaClient } from "@/generated/prisma/client";
import { extractMcpClientName, writeMcpAudit } from "@/server/mcp/audit";

/**
 * MCP Server 工厂（Phase C）。
 *
 * 架构要点（PRD §5.1 / 审计 §③⑥）：
 * - `createMcpHandler` 是**每请求构建**的工厂：principal 只存在于本次请求的
 *   `authInfo` 参数与闭包里，模块级无任何可变身份状态；
 * - 本阶段只有冒烟工具 `mcp_health_check`（Phase C 验收探针，证明
 *   Token → authInfo → 工具执行 → 审计落库整条链路）；真工具 Phase D 注册；
 * - 工具成功写 `success` 审计，异常写 `error`（写入失败不阻断响应）；
 * - 时区：TODO(mcp-phase-d) —— 真工具的 ServiceContext 时区按 owner 偏好读取；
 *   本阶段 health 无时区语义。
 */

export const MCP_SERVER_NAME = "personal-os-mcp";
export const MCP_SERVER_VERSION = "1.0.0";

/** principal 在 authInfo.extra 里携带的元数据（route.ts 构造时写入）。 */
export const AUTH_EXTRA_TOKEN_NAME = "tokenName";

export function createAuditedMcpHandler(hooks: {
  prisma: PrismaClient;
}): McpHttpHandler {
  return createMcpHandler(({ authInfo }) => {
    const principal = authInfoToPrincipal(authInfo);
    const clientName = readString(authInfo?.extra?.["clientName"]);
    const requestId = readString(authInfo?.extra?.["requestId"]);
    const prisma = hooks.prisma;

    const server = new McpServer({ name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION });

    // ---- mcp_health_check（Phase C 冒烟探针；Phase D 起替换为真工具集）----
    server.registerTool(
      "mcp_health_check",
      {
        description:
          "健康检查探针：验证 Token 认证与工具链路。返回服务器状态、时间、Token 名称与授权范围。",
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        inputSchema: {},
      },
      async () => {
        const startedAt = Date.now();
        const auditBase = {
          tokenId: principal?.tokenId ?? null,
          clientName,
          toolName: "mcp_health_check",
          requestId: requestId ?? undefined,
        };
        try {
          const result = {
            status: "ok" as const,
            serverTime: new Date().toISOString(),
            tokenName: principal?.name ?? null,
            scopes: principal?.scopes ?? [],
          };
          await writeMcpAudit(
            { ...auditBase, status: "success", durationMs: Date.now() - startedAt, resultCount: 1 },
            prisma,
          );
          // structuredContent-only：SDK 2.5 会自动补文本 content（审计 D11 裁定）。
          return { structuredContent: result, content: [] };
        } catch (error) {
          await writeMcpAudit(
            {
              ...auditBase,
              status: "error",
              errorCode: "INTERNAL_ERROR",
              durationMs: Date.now() - startedAt,
            },
            prisma,
          );
          throw error;
        }
      },
    );

    return server;
  });
}

/** 从 authInfo 还原 principal（token 元数据经 `extra` 透传，见 route.ts）。 */
function authInfoToPrincipal(authInfo: AuthInfo | undefined): {
  tokenId: string;
  name: string;
  scopes: string[];
} | null {
  if (authInfo === undefined || authInfo.clientId === "") {
    return null;
  }
  const name = readString(authInfo.extra?.[AUTH_EXTRA_TOKEN_NAME]);
  if (name === null) {
    return null;
  }
  return { tokenId: authInfo.clientId, name, scopes: authInfo.scopes };
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export { extractMcpClientName };
