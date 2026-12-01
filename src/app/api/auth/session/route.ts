import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { toOwnerDto } from "@/modules/auth/dto";

/**
 * GET /api/auth/session — 当前会话信息。
 * 带有效 Cookie → 200；无 Cookie / 会话失效 → 401 `UNAUTHENTICATED`。
 */
export const GET = withOwner(async ({ owner }) => {
  return ok({ owner: toOwnerDto(owner) });
});
