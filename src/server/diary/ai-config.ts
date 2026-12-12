import "server-only";
import { serverEnv } from "@/lib/env";
import type { AiConfig } from "@/server/ai/config";
import { aiConfigFromEnv } from "@/server/ai/server-config";

/**
 * 日记 AI 的双重开关。
 *
 * 只有 `DIARY_AI_ENABLED=true` 且现有 Phase 4 的 `AI_ENABLED=true` 且
 * Provider 配置完整时才允许发送日记正文。仅开启业务 AI 不会自动放开日记。
 */

export type DiaryAiResolution = {
  enabled: boolean;
  reason: "disabled" | "ai_unavailable" | "ready";
  ai: AiConfig;
};

export function resolveDiaryAi(diaryEnabled: boolean, ai: AiConfig): DiaryAiResolution {
  if (!diaryEnabled) {
    return { enabled: false, reason: "disabled", ai };
  }
  if (!ai.enabled) {
    return { enabled: false, reason: "ai_unavailable", ai };
  }
  return { enabled: true, reason: "ready", ai };
}

export function diaryAiConfigFromEnv(): DiaryAiResolution {
  return resolveDiaryAi(serverEnv.DIARY_AI_ENABLED === "true", aiConfigFromEnv());
}
