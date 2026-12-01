import type { NextRequest } from "next/server";
import { createRouteHandler } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { toOwnerDto } from "@/modules/auth/dto";
import { setupInputSchema } from "@/modules/auth/schemas";
import { appendSessionCookie } from "@/server/auth/cookie";
import { assertSameOrigin } from "@/server/auth/origin";
import { getClientIp } from "@/server/auth/tokens";
import { authService } from "@/server/services/auth-service";

/**
 * POST /api/auth/setup — 创建唯一所有者。
 *
 * 门禁：`owner_account` 行数 ≥ 1 → 409 `SETUP_CLOSED`；若配置了 `SETUP_TOKEN`，
 * 请求必须携带匹配的 token。
 */
export const POST = createRouteHandler(async (req: NextRequest) => {
  assertSameOrigin(req);

  const body = await readJsonBody(req);
  const input = setupInputSchema.parse(body);

  const result = await authService.createOwner({
    email: input.email,
    password: input.password,
    ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
    ...(input.setupToken === undefined ? {} : { setupToken: input.setupToken }),
  });

  const response = ok({ owner: toOwnerDto(result.owner) }, { status: 201 });
  appendSessionCookie(response, result.sessionToken, result.expiresAt);

  // 记录客户端 IP 仅用于日志诊断（不落库、不返回）
  void getClientIp(req);

  return response;
});
