import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { updatePreferencesInputSchema } from "@/modules/settings/schemas";
import { settingsService } from "@/server/services/settings-service";

/**
 * GET /api/settings — 账户信息 + 偏好。
 *
 * GET 不做同源校验（`assertSameOrigin` 只对非 GET/HEAD 生效），
 * 但仍必须登录：`withOwner` 是唯一入口。
 */
export const GET = withOwner(async ({ owner }) => {
  const result = await settingsService.getAccount(owner.id);
  return ok(result);
});

/**
 * PATCH /api/settings — 局部更新偏好。
 *
 * - 非法时区（如 `"Mars/Base"`）→ `updatePreferencesInputSchema.parse` 抛 `ZodError`
 *   → `createRouteHandler` 的 catch 归一为 400 `VALIDATION_FAILED`
 * - 未登录 → `withOwner` 先抛 401 `UNAUTHENTICATED`
 * - 浏览器发起的 PATCH 必须带 `Origin`（CSRF 同源校验），缺失即 403
 */
export const PATCH = withOwner(async ({ req, owner }) => {
  const body = await readJsonBody(req);
  const input = updatePreferencesInputSchema.parse(body);
  const preferences = await settingsService.updatePreferences(owner.id, input);
  return ok({ preferences });
});
