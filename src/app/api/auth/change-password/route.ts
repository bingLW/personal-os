import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { changePasswordInputSchema } from "@/modules/auth/schemas";
import { authService } from "@/server/services/auth-service";

/**
 * POST /api/auth/change-password — 改密。
 *
 * 成功后：当前会话仍有效，**其它会话全部失效**；返回 204。
 * 旧密码不正确 → 400 `VALIDATION_FAILED`（字段级错误）。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const body = await readJsonBody(req);
  const input = changePasswordInputSchema.parse(body);

  await authService.changePassword({
    ownerId: owner.id,
    sessionId: owner.sessionId,
    currentPassword: input.currentPassword,
    newPassword: input.newPassword,
  });

  return new Response(null, { status: 204 });
});
