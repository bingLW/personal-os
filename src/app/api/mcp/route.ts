import type { NextRequest } from "next/server";
import {
  hostHeaderValidationResponse,
  originValidationResponse,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { mcpConfigFromEnv, mcpDisabledResponse, mcpBodyTooLargeResponse, mcpHttpError } from "@/server/mcp/config";
import { newMcpRequestId, writeMcpAudit, extractMcpClientName } from "@/server/mcp/audit";
import { createAuditedMcpHandler, AUTH_EXTRA_TOKEN_NAME } from "@/server/mcp/server-factory";
import { mcpTokenService } from "@/server/services/mcp-token-service";
import { createServiceContext } from "@/server/services/context";
import { prisma } from "@/server/db/client";

/**
 * POST /api/mcp — MCP 协议端点（Phase C，Streamable HTTP、stateless）。
 *
 * 处理顺序（不可调整，见 docs/mcp/implementation-audit.md §③⑥）：
 * 1. `MCP_SERVER_ENABLED != true` → 503 `MCP_DISABLED`（关闭态固定行为）；
 * 2. Host 校验（SDK `hostHeaderValidationResponse`；allowlist = APP_URL host +
 *    localhost，SDK 语义为 hostname 级、忽略端口）；
 * 3. Origin 校验：`MCP_ALLOWED_ORIGINS` 非空 → SDK `originValidationResponse`
 *    精确匹配（Origin 的 hostname 须在列表中）；为空 → 只放行"无 Origin 或
 *    与 Host 同源"，拒绝任何跨源浏览器请求；
 * 4. 请求体上限 1 MiB（Content-Length 预检）；
 * 5. Bearer Token → `mcpTokenService.authenticate`（失败在 **HTTP 层**直接返回，
 *    不进 JSON-RPC；同时落 `denied` 审计）；
 * 6. 构造 `authInfo`（clientId = tokenId，scopes 从 principal）→
 *    `handler.fetch(request, { authInfo })`。
 *
 * - 只导出 POST：stateless 模式下 GET/DELETE 由 SDK 以 405 + `Allow: POST`
 *   应答（审计 §⑥ 结论）；OPTIONS 本阶段不做（无 CORS 需求）。
 * - 认证失败 / 拒绝路径的审计**必须**落（`denied` status）；
 * - 身份隔离：principal 只进 authInfo 与请求闭包，模块级无可变身份状态。
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 请求体上限：1 MiB（PRD §10）。 */
const MAX_BODY_BYTES = 1024 * 1024;

/** Host / Origin 校验的 allowlist：APP_URL 主机名 + 本地回环（hostname 级）。 */
function allowedHostnames(): string[] {
  const hosts = new Set<string>(["localhost", "127.0.0.1"]);
  try {
    hosts.add(new URL(process.env.APP_URL ?? "http://localhost:3001").hostname);
  } catch {
    // APP_URL 非法时仅允许本地（env.ts 已做格式校验，这里是兜底）。
  }
  return [...hosts];
}

/** 判定 Origin 是否与请求 Host 同源（无 allowlist 时的默认策略）。 */
function isSameOrigin(request: Request, origin: string): boolean {
  try {
    const originUrl = new URL(origin);
    const host = request.headers.get("host");
    if (host === null) {
      return false;
    }
    return originUrl.host === host || originUrl.hostname === new URL(`http://${host}`).hostname;
  } catch {
    return false;
  }
}

/** Origin 校验：返回拒绝响应或 null（放行）。 */
function checkOrigin(request: Request): Response | null {
  const { allowedOrigins } = mcpConfigFromEnv();
  const origin = request.headers.get("origin");

  if (origin === null || origin.trim() === "") {
    // 非浏览器客户端（无 Origin）：继续走 Bearer 认证。
    return null;
  }
  if (allowedOrigins.length > 0) {
    // 精确 allowlist：走 SDK helper（Origin 的 hostname 须在列表中；
    // 列表项同时接受完整 Origin URL 与裸 hostname 两种写法）。
    const hostnames = allowedOrigins.map((value) => {
      try {
        return new URL(value).hostname;
      } catch {
        return value;
      }
    });
    return (
      originValidationResponse(request, hostnames) ??
      (hostnames.includes(origin) ? null : mcpHttpError("UNAUTHENTICATED", "请求来源不被允许"))
    );
  }
  // allowlist 为空：同源放行，跨源一律拒绝（防浏览器端 CSRF / DNS rebinding）。
  return isSameOrigin(request, origin)
    ? null
    : mcpHttpError("UNAUTHENTICATED", "请求来源不被允许");
}

export async function POST(req: NextRequest): Promise<Response> {
  const config = mcpConfigFromEnv();

  // 1) 总开关
  if (!config.enabled) {
    return mcpDisabledResponse();
  }

  // 2) Host 校验（挡 DNS rebinding：Host 缺失或不在 allowlist → 403）
  const hostRejected = hostHeaderValidationResponse(req, allowedHostnames());
  if (hostRejected !== undefined) {
    return hostRejected;
  }

  // 3) Origin 校验
  const originRejected = checkOrigin(req);
  if (originRejected !== null) {
    return originRejected;
  }

  // 4) 请求体上限：Content-Length 预检
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return mcpBodyTooLargeResponse(MAX_BODY_BYTES);
  }

  // 5) Bearer Token 认证（HTTP 层，不进 JSON-RPC）
  const authorization = req.headers.get("authorization") ?? "";
  const bearer = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : "";
  if (bearer === "") {
    return mcpHttpError("UNAUTHENTICATED");
  }

  const requestId = newMcpRequestId();
  const clientName = extractMcpClientName(req);

  const authCtx = createServiceContext({
    // TODO(mcp-phase-d): 真工具的时区按 owner 偏好读取；本阶段无时区语义。
    prisma,
    now: new Date(),
  });
  const auth = await mcpTokenService.authenticate(bearer, authCtx);
  if (!auth.ok) {
    // 拒绝路径的审计必须落（denied），写入失败不阻断响应。
    await writeMcpAudit(
      {
        tokenId: null,
        clientName,
        toolName: "mcp:authenticate",
        status: "denied",
        errorCode: auth.error.code,
        durationMs: 0,
        requestId,
      },
      prisma,
    );
    return mcpHttpError(auth.error.code, auth.error.message);
  }

  // 6) 构造 authInfo → SDK handler（每请求新工厂闭包）
  const principal = auth.principal;
  const authInfo: AuthInfo = {
    token: bearer,
    clientId: principal.tokenId,
    scopes: principal.scopes,
    extra: {
      [AUTH_EXTRA_TOKEN_NAME]: principal.name,
      clientName,
      requestId,
    },
  };

  const handler = createAuditedMcpHandler({ prisma });
  return handler.fetch(req, { authInfo });
}
