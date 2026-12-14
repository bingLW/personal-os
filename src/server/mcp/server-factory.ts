import "server-only";
import {
  McpServer,
  createMcpHandler,
  type AuthInfo,
  type McpHttpHandler,
} from "@modelcontextprotocol/server";
import type { McpScope } from "@/modules/mcp/scopes";
import type { PrismaClient } from "@/generated/prisma/client";
import { extractMcpClientName, writeMcpAudit } from "@/server/mcp/audit";
import { McpToolError, type McpToolContext } from "./tools/shared";
import type { McpToolDefinition, McpToolResult } from "./tools/definition";
import { getPersonalOverviewTool } from "./tools/overview";
import { getWorkSummaryTool } from "./tools/work-summary";
import { getFitnessSummaryTool } from "./tools/fitness-summary";
import { getLearningSummaryTool } from "./tools/learning-summary";
import { searchDiaryTool } from "./tools/search-diary";
import { getDiaryEntryTool } from "./tools/diary-entry";
import { getGoalProgressTool } from "./tools/goal-progress";
import { getReviewHistoryTool } from "./tools/review-history";
import { getCrossDomainAnalyticsTool } from "./tools/cross-domain-analytics";
import { getPersonalTimelineTool } from "./tools/personal-timeline";

/**
 * MCP Server 工厂（Phase D：10 个领域只读工具 + health 探针）。
 *
 * 架构要点（PRD §5.1 / 审计 §③⑥）：
 * - `createMcpHandler` 是**每请求构建**的工厂：principal 只存在于本次请求的
 *   `authInfo` 参数与闭包里，模块级无任何可变身份状态；
 * - **工具按 principal scopes 动态注册**（PRD §7.2 推荐）：未授权 scope 的工具
 *   不出现在 tools/list；**执行时再验一次** requiredScopes（列表过滤是 UX，
 *   不是安全边界）→ McpToolError(FORBIDDEN_SCOPE) 走 JSON-RPC tool error + denied 审计；
 * - owner 时区偏好：每请求从 `prisma.ownerAccount` 读 `timezone` /
 *   `weekStartsOn`（Phase C 的 TODO(mcp-phase-d) 在此落地；不缓存跨请求）；
 * - 工具结果只返回 structuredContent（SDK 自动补文本 content，D11 裁定）；
 * - 审计三态：success / error / denied；写入失败不阻断响应。
 */

export const MCP_SERVER_NAME = "personal-os-mcp";
export const MCP_SERVER_VERSION = "1.0.0";

/** principal 在 authInfo.extra 里携带的元数据（route.ts 构造时写入）。 */
export const AUTH_EXTRA_TOKEN_NAME = "tokenName";

/** 全部领域工具（注册顺序即 tools/list 顺序）。 */
const DOMAIN_TOOLS: readonly McpToolDefinition[] = [
  getPersonalOverviewTool,
  getWorkSummaryTool,
  getFitnessSummaryTool,
  getLearningSummaryTool,
  searchDiaryTool,
  getDiaryEntryTool,
  getGoalProgressTool,
  getReviewHistoryTool,
  getCrossDomainAnalyticsTool,
  getPersonalTimelineTool,
];

export function createAuditedMcpHandler(hooks: {
  prisma: PrismaClient;
}): McpHttpHandler {
  return createMcpHandler(({ authInfo }) => {
    const principal = authInfoToPrincipal(authInfo);
    const clientName = readString(authInfo?.extra?.["clientName"]);
    const requestId = readString(authInfo?.extra?.["requestId"]);
    const prisma = hooks.prisma;

    const server = new McpServer({ name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION });

    // ---- mcp_health_check（Phase C 冒烟探针，回归保留）----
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

    // ---- 领域工具：按 principal scopes 动态注册 ----
    if (principal !== null) {
      const scopes = new Set<McpScope>(principal.scopes);
      for (const tool of DOMAIN_TOOLS) {
        const authorized = tool.requiredScopes.every((scope) => scopes.has(scope));
        if (!authorized) {
          // 列表级过滤：未授权工具不出现在 tools/list（UX 层；安全边界在执行时）
          continue;
        }
        registerDomainTool(server, tool, { prisma, principal, clientName, requestId });
      }
    }

    return server;
  });
}

/** 注册单个领域工具（Zod 校验 + 执行时 scope 二次校验 + 三态审计 + 错误映射）。 */
function registerDomainTool(
  server: McpServer,
  tool: McpToolDefinition,
  deps: {
    prisma: PrismaClient;
    principal: { tokenId: string; name: string; scopes: McpScope[] };
    clientName: string | null;
    requestId: string | null;
  },
): void {
  server.registerTool(
    tool.name,
    {
      description: tool.description,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      // SDK 用这个 shape 过滤参数（不声明的字段会被剥离——实测），
      // 与工具内部 inputSchema 同源，见 definition.ts 契约注释。
      // 类型注意：SDK 的 ZodRawShape 定义来自 `zod/v4` 子路径，与本仓库
      // `zod` 主入口的 $ZodType 存在名义差异（运行时同一实现），此处显式桥接。
      inputSchema: tool.inputShape as Record<string, never>,
    },
    async (rawArgs: unknown) => {
      const startedAt = Date.now();
      const auditBase = {
        tokenId: deps.principal.tokenId,
        clientName: deps.clientName,
        toolName: tool.name,
        requestId: deps.requestId ?? undefined,
      };

      // ① Zod 入参校验（strict schema）
      const parsed = tool.inputSchema.safeParse(rawArgs ?? {});
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const message = firstIssue
          ? `${firstIssue.path.join(".") || "input"}: ${firstIssue.message}`
          : "入参校验失败";
        await writeMcpAudit(
          {
            ...auditBase,
            status: "denied",
            errorCode: "INVALID_ARGUMENT",
            durationMs: Date.now() - startedAt,
          },
          deps.prisma,
        );
        return toToolErrorResult("INVALID_ARGUMENT", message);
      }

      // ② 执行时 scope 二次校验（安全边界，不依赖列表过滤）
      const scopeSet = new Set<McpScope>(deps.principal.scopes);
      const missing = tool.requiredScopes.filter((scope) => !scopeSet.has(scope));
      if (missing.length > 0) {
        await writeMcpAudit(
          {
            ...auditBase,
            status: "denied",
            errorCode: "FORBIDDEN_SCOPE",
            durationMs: Date.now() - startedAt,
          },
          deps.prisma,
        );
        return toToolErrorResult("FORBIDDEN_SCOPE", `缺少所需 scope：${missing.join("、")}`);
      }

      // ③ owner 偏好（时区 / 周起始）——每请求读库，不缓存跨请求
      const owner = await deps.prisma.ownerAccount.findFirst({
        select: { timezone: true, weekStartsOn: true },
      });
      const toolCtx: McpToolContext = {
        principal: deps.principal,
        ctx: {
          prisma: deps.prisma,
          timeZone: owner?.timezone ?? "UTC",
          actor: "OWNER",
          now: new Date(),
          // MCP 工具是只读路径，不写业务审计（mcp_audit_log 才是它的审计面）
          recordAudit: async () => {},
        },
        weekStartsOn: normalizeWeekStartsOn(owner?.weekStartsOn ?? undefined),
      };

      // ④ 执行（McpToolError → 稳定错误码；其它 → INTERNAL_ERROR 不漏堆栈）
      try {
        const result: McpToolResult = await tool.handler(parsed.data, toolCtx);
        await writeMcpAudit(
          {
            ...auditBase,
            status: "success",
            durationMs: Date.now() - startedAt,
            resultCount: result.resultCount ?? undefined,
          },
          deps.prisma,
        );
        return { structuredContent: result.structuredContent, content: [] };
      } catch (error) {
        const isToolError = error instanceof McpToolError;
        const code = isToolError ? error.mcpCode : "INTERNAL_ERROR";
        const message = isToolError ? error.message : "服务器内部错误";
        await writeMcpAudit(
          {
            ...auditBase,
            status: isToolError ? "denied" : "error",
            errorCode: code,
            durationMs: Date.now() - startedAt,
          },
          deps.prisma,
        );
        return toToolErrorResult(code, message);
      }
    },
  );
}

/** 工具级错误结果：JSON-RPC tool error（isError 语义）。 */
function toToolErrorResult(code: string, message: string): {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
} {
  return {
    content: [{ type: "text", text: `MCP ${code}: ${message}` }],
    isError: true,
  };
}

function normalizeWeekStartsOn(value: number | undefined): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  if (value === undefined || value < 0 || value > 6 || !Number.isInteger(value)) {
    return 1;
  }
  return value as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

/** 从 authInfo 还原 principal（token 元数据经 `extra` 透传，见 route.ts）。 */
function authInfoToPrincipal(authInfo: AuthInfo | undefined): {
  tokenId: string;
  name: string;
  scopes: McpScope[];
} | null {
  if (authInfo === undefined || authInfo.clientId === "") {
    return null;
  }
  const name = readString(authInfo.extra?.[AUTH_EXTRA_TOKEN_NAME]);
  if (name === null) {
    return null;
  }
  return { tokenId: authInfo.clientId, name, scopes: authInfo.scopes as McpScope[] };
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export { extractMcpClientName };
