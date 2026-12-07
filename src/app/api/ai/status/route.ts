import { withOwner } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { toAiStatus } from "@/server/ai/config";
import { aiConfigFromEnv } from "@/server/ai/server-config";

/**
 * GET /api/ai/status — AI 开关与配置状态（Phase 4 / P4-D2）。
 *
 * 只返回布尔与变量名，**永不返回** AI_API_KEY；`baseUrlHost` 也不含路径与查询。
 */
export const GET = withOwner(async () => {
  return ok(toAiStatus(aiConfigFromEnv()));
});
