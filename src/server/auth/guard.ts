import "server-only";
import type { NextRequest } from "next/server";
import type { AuthenticatedOwner } from "@/lib/api/handler";
import { AppError } from "@/lib/errors/app-error";
import { readSessionTokenFromHeaders } from "./cookie";
import { assertSameOrigin } from "./origin";
import { validateSession } from "./session";

/**
 * 从请求中取出并校验会话，返回当前所有者。
 *
 * 执行顺序（不可调整，phase0-design.md §4.2）：
 * 1. `assertSameOrigin`（仅对非 GET/HEAD 生效）
 * 2. 读 `pos_session` Cookie → 无则 401
 * 3. `validateSession` → 无效则 401
 */
export async function requireOwnerFromRequest(req: NextRequest): Promise<AuthenticatedOwner> {
  assertSameOrigin(req);

  const token = readSessionTokenFromHeaders(req);
  if (token === null) {
    throw AppError.unauthenticated();
  }

  const validated = await validateSession(token);
  if (validated === null) {
    throw AppError.unauthenticated();
  }

  return validated.owner;
}
