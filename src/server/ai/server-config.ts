import "server-only";
import { serverEnv } from "@/lib/env";
import { resolveAiConfig, type AiConfig } from "./config";

/** 从进程环境解析 AI 配置的唯一服务端入口（页面与路由共用）。 */
export function aiConfigFromEnv(): AiConfig {
  return resolveAiConfig({
    AI_ENABLED: serverEnv.AI_ENABLED,
    AI_BASE_URL: serverEnv.AI_BASE_URL,
    AI_API_KEY: serverEnv.AI_API_KEY,
    AI_MODEL: serverEnv.AI_MODEL,
    AI_TIMEOUT_MS: serverEnv.AI_TIMEOUT_MS,
  });
}
