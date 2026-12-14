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
import { DOMAIN_TOOLS, MCP_SERVER_NAME, MCP_SERVER_VERSION } from "./tools-registry";
import {
  renderCapabilities,
  renderDataDictionary,
  renderSecurityModel,
} from "./resources/render";
import { MCP_PROMPTS } from "./prompts/templates";
import { checkRateLimit, HEAVY_TOOLS } from "./rate-limit";
import { McpTimeoutError, withMcpTimeout } from "./timeout";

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

export { MCP_SERVER_NAME, MCP_SERVER_VERSION };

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
        // Phase F：health 也计入全量限流档（探测同样是请求）。
        if (principal !== null) {
          const rate = checkRateLimit(principal.tokenId, false);
          if (!rate.allowed) {
            const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
            await writeMcpAudit(
              {
                ...auditBase,
                status: "denied",
                errorCode: "RATE_LIMITED",
                durationMs: Date.now() - startedAt,
              },
              prisma,
            );
            return toToolErrorResult(
              "RATE_LIMITED",
              `请求过于频繁，请 ${retryAfterSeconds} 秒后重试`,
            );
          }
        }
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

    // ---- Resources（Phase E）：3 个只读资源；内容层按 scope 裁剪 ----
    // resources/list 不做注册过滤（3 个 URI 对所有 token 可见）；
    // capabilities 的**内容**按 principal scopes 裁剪（与 tools/list 口径一致）。
    registerMcpResources(server, { prisma, principal, clientName, requestId });

    // ---- Prompts（Phase E）：4 个纯文本模板（不调 LLM、无业务逻辑）----
    registerMcpPrompts(server, { prisma, principal, clientName, requestId });

    return server;
  });
}

/** Resource / Prompt 注册共用的审计与 principal 依赖。 */
type McpSurfaceDeps = {
  prisma: PrismaClient;
  principal: { tokenId: string; name: string; scopes: McpScope[] } | null;
  clientName: string | null;
  requestId: string | null;
};

/** 读回调包装：限流（全量档）+ 审计（toolName = resource URI）+ 渲染。 */
function withResourceAudit(
  uri: string,
  deps: McpSurfaceDeps,
  render: () => string,
): (uri: URL) => Promise<{ contents: Array<{ uri: string; mimeType: string; text: string }> }> {
  return async () => {
    const startedAt = Date.now();
    // Phase F：resources 读取计入全量限流档（heavy=false）。
    const principalId = deps.principal?.tokenId ?? "anonymous";
    const rate = checkRateLimit(principalId, false);
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
      await writeMcpAudit(
        {
          tokenId: deps.principal?.tokenId ?? null,
          clientName: deps.clientName,
          toolName: `resource:${uri}`,
          status: "denied",
          errorCode: "RATE_LIMITED",
          durationMs: Date.now() - startedAt,
          requestId: deps.requestId ?? undefined,
        },
        deps.prisma,
      );
      throw new RateLimitedError(retryAfterSeconds);
    }
    try {
      const text = render();
      await writeMcpAudit(
        {
          tokenId: deps.principal?.tokenId ?? null,
          clientName: deps.clientName,
          toolName: `resource:${uri}`,
          status: "success",
          durationMs: Date.now() - startedAt,
          resultCount: 1,
          requestId: deps.requestId ?? undefined,
        },
        deps.prisma,
      );
      return { contents: [{ uri, mimeType: "text/markdown", text }] };
    } catch (error) {
      await writeMcpAudit(
        {
          tokenId: deps.principal?.tokenId ?? null,
          clientName: deps.clientName,
          toolName: `resource:${uri}`,
          status: "error",
          errorCode: "INTERNAL_ERROR",
          durationMs: Date.now() - startedAt,
          requestId: deps.requestId ?? undefined,
        },
        deps.prisma,
      );
      throw error;
    }
  };
}

/** 限流拒绝错误（resource/prompt 回调抛出，SDK 映射为协议错误）。 */
class RateLimitedError extends Error {
  constructor(retryAfterSeconds: number) {
    super(`请求过于频繁，请 ${retryAfterSeconds} 秒后重试`);
    this.name = "RateLimitedError";
  }
}

/** 注册 3 个 Resource。 */
function registerMcpResources(server: McpServer, deps: McpSurfaceDeps): void {
  const appVersion = process.env["npm_package_version"] ?? "0.1.0";

  server.registerResource(
    "capabilities",
    "personal-os://capabilities",
    {
      description:
        "实例版本、协议版本与当前 Token 可用的工具域清单（按 scope 裁剪，与 tools/list 一致）。",
      mimeType: "text/markdown",
    },
    withResourceAudit(
      "personal-os://capabilities",
      deps,
      () => renderCapabilities(appVersion, deps.principal),
    ),
  );

  server.registerResource(
    "data-dictionary",
    "personal-os://data-dictionary",
    {
      description:
        "各领域指标的数据口径表：名称、单位、统计定义、数据来源与已知限制（口径不按 scope 裁剪）。",
      mimeType: "text/markdown",
    },
    withResourceAudit(
      "personal-os://data-dictionary",
      deps,
      () => renderDataDictionary(deps.principal),
    ),
  );

  server.registerResource(
    "security-model",
    "personal-os://security-model",
    {
      description: "只读边界、Token 生命周期、scope 语义、不可信数据声明与 Origin 策略。",
      mimeType: "text/markdown",
    },
    withResourceAudit("personal-os://security-model", deps, () => renderSecurityModel()),
  );
}

/** 注册 4 个 Prompt。 */
function registerMcpPrompts(server: McpServer, deps: McpSurfaceDeps): void {
  for (const prompt of MCP_PROMPTS) {
    server.registerPrompt(
      prompt.name,
      {
        description: prompt.description,
        argsSchema: prompt.argsSchema as Record<string, never>,
      },
      async (args: unknown) => {
        const startedAt = Date.now();
        // Phase F：prompts 读取计入全量限流档。
        const principalId = deps.principal?.tokenId ?? "anonymous";
        const rate = checkRateLimit(principalId, false);
        if (!rate.allowed) {
          const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
          await writeMcpAudit(
            {
              tokenId: deps.principal?.tokenId ?? null,
              clientName: deps.clientName,
              toolName: `prompt:${prompt.name}`,
              status: "denied",
              errorCode: "RATE_LIMITED",
              durationMs: Date.now() - startedAt,
              requestId: deps.requestId ?? undefined,
            },
            deps.prisma,
          );
          throw new RateLimitedError(retryAfterSeconds);
        }
        try {
          const text = (prompt as { render: (args: unknown) => string }).render(args ?? {});
          await writeMcpAudit(
            {
              tokenId: deps.principal?.tokenId ?? null,
              clientName: deps.clientName,
              toolName: `prompt:${prompt.name}`,
              status: "success",
              durationMs: Date.now() - startedAt,
              resultCount: 1,
              requestId: deps.requestId ?? undefined,
            },
            deps.prisma,
          );
          return {
            messages: [{ role: "user", content: { type: "text", text } }],
          };
        } catch (error) {
          await writeMcpAudit(
            {
              tokenId: deps.principal?.tokenId ?? null,
              clientName: deps.clientName,
              toolName: `prompt:${prompt.name}`,
              status: "error",
              errorCode: "INTERNAL_ERROR",
              durationMs: Date.now() - startedAt,
              requestId: deps.requestId ?? undefined,
            },
            deps.prisma,
          );
          throw error;
        }
      },
    );
  }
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

      // ⓪ 限流（Phase F）：每 Token 滑动窗口；重型工具另设低档。
      // RATE_LIMITED 是 HTTP 语义但在工具层表达（调用已进入 JSON-RPC），
      // denied 审计照落；Retry-After 秒数写进错误信息。
      const heavy = HEAVY_TOOLS.has(tool.name);
      const rate = checkRateLimit(deps.principal.tokenId, heavy);
      if (!rate.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
        await writeMcpAudit(
          {
            ...auditBase,
            status: "denied",
            errorCode: "RATE_LIMITED",
            durationMs: Date.now() - startedAt,
          },
          deps.prisma,
        );
        return toToolErrorResult(
          "RATE_LIMITED",
          `请求过于频繁（${heavy ? "重型工具" : "全量"}窗口已达上限），请 ${retryAfterSeconds} 秒后重试`,
        );
      }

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
      //    外层套 Phase F 超时：超时后放弃等待（底层查询不会被取消——
      //    service 层不支持 AbortSignal，见 timeout.ts 注释）。
      try {
        const result: McpToolResult = await withMcpTimeout(() =>
          tool.handler(parsed.data, toolCtx),
        );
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
        // Phase F 超时：TOOL_TIMEOUT 是 error（不是 denied——执行已开始），
        // durationMs 记实际竞态耗时。
        const isTimeout = error instanceof McpTimeoutError;
        const isToolError = error instanceof McpToolError;
        const code = isTimeout ? "TOOL_TIMEOUT" : isToolError ? error.mcpCode : "INTERNAL_ERROR";
        const message = isTimeout
          ? error.message
          : isToolError
            ? error.message
            : "服务器内部错误";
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
