import { withOwner } from "@/lib/api/handler";
import { appendClearedSessionCookie } from "@/server/auth/cookie";
import { authService } from "@/server/services/auth-service";

/**
 * POST /api/auth/logout — 撤销当前会话并清除 Cookie。
 * 成功返回 204（无响应体）。
 */
export const POST = withOwner(async ({ owner }) => {
  await authService.logout(owner.sessionId, owner.id);

  const response = new Response(null, { status: 204 });
  appendClearedSessionCookie(response);
  return response;
});
