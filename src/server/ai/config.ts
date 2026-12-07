import "server-only";

/**
 * AI 配置解析（Phase 4 / P4-D2）。
 *
 * 纯函数，不读全局 env：`serverEnv` 在启动期已做类型与范围校验，这里只做
 * 「开关 + 齐全度 + BASE_URL 协议」判定，便于单测覆盖全部组合。
 *
 * `AI_ENABLED=true` 但缺 Key / URL / Model 时返回 `unconfigured`，**不抛错**：
 * AI 是可选增强，配置不完整不能让基础系统起不来。
 */

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const DEFAULT_TIMEOUT_MS = 20_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 120_000;

export type AiEnvInput = {
  AI_ENABLED?: string | undefined;
  AI_BASE_URL?: string | undefined;
  AI_API_KEY?: string | undefined;
  AI_MODEL?: string | undefined;
  AI_TIMEOUT_MS?: string | number | undefined;
};

export type AiConfig =
  | { enabled: false; reason: "disabled" }
  | { enabled: false; reason: "unconfigured"; missing: string[] }
  | { enabled: false; reason: "invalid"; message: string }
  | {
      enabled: true;
      baseUrl: string;
      apiKey: string;
      model: string;
      timeoutMs: number;
    };

/** 去掉末尾斜杠：provider 自己拼 `/chat/completions`，避免双斜杠。 */
function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function resolveTimeout(value: string | number | undefined): number | null {
  if (value === undefined || value === "") {
    return DEFAULT_TIMEOUT_MS;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < MIN_TIMEOUT_MS || parsed > MAX_TIMEOUT_MS) {
    return null;
  }
  return parsed;
}

export function resolveAiConfig(input: AiEnvInput): AiConfig {
  if (input.AI_ENABLED !== "true") {
    return { enabled: false, reason: "disabled" };
  }

  const missing: string[] = [];
  const baseUrl = normalizeBaseUrl(input.AI_BASE_URL ?? "");
  const apiKey = (input.AI_API_KEY ?? "").trim();
  const model = (input.AI_MODEL ?? "").trim();
  if (baseUrl === "") missing.push("AI_BASE_URL");
  if (apiKey === "") missing.push("AI_API_KEY");
  if (model === "") missing.push("AI_MODEL");
  if (missing.length > 0) {
    return { enabled: false, reason: "unconfigured", missing };
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return { enabled: false, reason: "invalid", message: "AI_BASE_URL 不是合法 URL" };
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTNAMES.has(url.hostname))) {
    return {
      enabled: false,
      reason: "invalid",
      message: "AI_BASE_URL 必须使用 https://（仅 localhost/127.0.0.1 允许 http）",
    };
  }

  const timeoutMs = resolveTimeout(input.AI_TIMEOUT_MS);
  if (timeoutMs === null) {
    return {
      enabled: false,
      reason: "invalid",
      message: `AI_TIMEOUT_MS 必须是 ${MIN_TIMEOUT_MS}–${MAX_TIMEOUT_MS} 之间的整数`,
    };
  }

  return { enabled: true, baseUrl, apiKey, model, timeoutMs };
}

/** 状态接口的公开形状：绝不包含 apiKey。 */
export type AiStatus = {
  /** 环境变量开关是否打开（含打开但未配置/不合法）。 */
  enabled: boolean;
  /** 是否真正可用（开关打开且配置齐全合法）。 */
  ready: boolean;
  reason: "disabled" | "unconfigured" | "invalid" | null;
  missing: string[];
  message: string | null;
  model: string | null;
  baseUrlHost: string | null;
  timeoutMs: number | null;
};

export function toAiStatus(config: AiConfig): AiStatus {
  if (config.enabled) {
    return {
      enabled: true,
      ready: true,
      reason: null,
      missing: [],
      message: null,
      model: config.model,
      baseUrlHost: new URL(config.baseUrl).host,
      timeoutMs: config.timeoutMs,
    };
  }
  return {
    enabled: config.reason !== "disabled",
    ready: false,
    reason: config.reason,
    missing: config.reason === "unconfigured" ? config.missing : [],
    message: config.reason === "invalid" ? config.message : null,
    model: null,
    baseUrlHost: null,
    timeoutMs: null,
  };
}
