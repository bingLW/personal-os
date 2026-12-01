import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { requireOwnerFromRequest } from "@/server/auth/guard";
import { fail } from "./response";

/**
 * 已认证的请求主体。**不含** `passwordHash`，只放业务需要的最小字段。
 */
export type AuthenticatedOwner = {
  id: string;
  email: string;
  timezone: string;
  weekStartsOn: number;
  sessionId: string;
};

/**
 * 通用 Route Handler 包装器：捕获异常 → 映射 HTTP → 统一响应体。
 *
 * 这是全项目**唯一**的 catch 点（phase0-design.md §11.2）：
 * Route Handler 内不允许 `try/catch` 后手写 `NextResponse.json`。
 */
export function createRouteHandler<Ctx = unknown>(
  handler: (req: NextRequest, ctx: Ctx) => Promise<Response>,
): (req: NextRequest, ctx: Ctx) => Promise<Response> {
  return async (req: NextRequest, ctx: Ctx): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    try {
      return await handler(req, ctx);
    } catch (error) {
      return fail(error, { requestId, path: safePathname(req) });
    }
  };
}

/** 安全读取 pathname：`req.nextUrl` 在极端情况下可能不可用。 */
export function safePathname(req: NextRequest): string {
  try {
    return req.nextUrl.pathname;
  } catch {
    return "unknown";
  }
}

/** 生成/透传请求 ID，供日志串联。 */
export function resolveRequestId(req: NextRequest): string {
  return req.headers.get("x-request-id") ?? randomUUID();
}

/**
 * 需要认证的包装：同源校验 + 会话校验 + 注入 owner。
 *
 * 执行顺序不可调整（phase0-design.md §4.2）：
 * 1. `assertSameOrigin(req)`（仅对非 GET/HEAD 生效）
 * 2. 读 `pos_session` Cookie → 无则 401
 * 3. `sessionService.validate(token)` → 无效则 401
 * 4. 注入 `owner` 调业务 handler
 * 5. 任何异常由 `createRouteHandler` 的 catch 归一
 *
 * 任何需要登录的 Route Handler **必须**用它，没有例外。
 */
export function withOwner<Ctx = unknown>(
  handler: (args: { req: NextRequest; ctx: Ctx; owner: AuthenticatedOwner }) => Promise<Response>,
): (req: NextRequest, ctx: Ctx) => Promise<Response> {
  return createRouteHandler<Ctx>(async (req, ctx) => {
    const owner = await requireOwnerFromRequest(req);
    return handler({ req, ctx, owner });
  });
}
