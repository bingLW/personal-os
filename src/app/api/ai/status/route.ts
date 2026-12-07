import { serverEnv } from "@/lib/env";
import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { resolveAiConfig, toAiStatus } from "@/server/ai/config";

/**
 * GET /api/ai/status — AI 开关与配置状态（Phase 4 / P4-D2）。
 *
 * 只返回布尔与变量名，**永不返回** AI_API_KEY；`baseUrlHost` 也不含路径与查询。
 */
export const GET = withOwner(async () => {
  const config = resolveAiConfig({
    AI_ENABLED: serverEnv.AI_ENABLED,
    AI_BASE_URL: serverEnv.AI_BASE_URL,
    AI_API_KEY: serverEnv.AI_API_KEY,
    AI_MODEL: serverEnv.AI_MODEL,
    AI_TIMEOUT_MS: serverEnv.AI_TIMEOUT_MS,
  });
  return ok(toAiStatus(config));
});
