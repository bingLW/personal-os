import type { NextRequest } from "next/server";
import { createRouteHandler } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { toOwnerDto } from "@/modules/auth/dto";
import { loginInputSchema } from "@/modules/auth/schemas";
import { appendSessionCookie } from "@/server/auth/cookie";
import { assertSameOrigin } from "@/server/auth/origin";
import { getClientIp } from "@/server/auth/tokens";
import { authService } from "@/server/services/auth-service";

/**
 * POST /api/auth/login
 *
 * 失败码：401 `UNAUTHENTICATED`（凭据错误）/ 429 `RATE_LIMITED`（限速锁定）。
 */
export const POST = createRouteHandler(async (req: NextRequest) => {
  assertSameOrigin(req);

  const body = await readJsonBody(req);
  const input = loginInputSchema.parse(body);

  const userAgent = req.headers.get("user-agent") ?? undefined;

  const result = await authService.login({
    email: input.email,
    password: input.password,
    ip: getClientIp(req),
    ...(userAgent === undefined ? {} : { userAgent }),
  });

  const response = ok({ owner: toOwnerDto(result.owner) }, { status: 200 });
  appendSessionCookie(response, result.sessionToken, result.expiresAt);
  return response;
});
