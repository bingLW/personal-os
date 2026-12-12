import "server-only";
import { serverEnv } from "@/lib/env";

/**
 * Memos 配置解析（服务端唯一入口）。
 *
 * 开关、URL、PAT、Webhook secret 全部来自环境变量；状态接口只暴露 host 与布尔值。
 * `MEMOS_SYNC_ENABLED=false` 时同步接口一律拒绝，但连接测试仍可用于启用前自检。
 */

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type MemosEnvInput = {
  MEMOS_SYNC_ENABLED?: string | undefined;
  MEMOS_BASE_URL?: string | undefined;
  MEMOS_API_BASE_PATH?: string | undefined;
  MEMOS_PAT?: string | undefined;
  MEMOS_WEBHOOK_SECRET?: string | undefined;
};

export type MemosConfig = {
  syncEnabled: boolean;
  configured: boolean;
  webhookConfigured: boolean;
  baseUrl: string;
  apiBasePath: string;
  pat: string;
  webhookSecret: string;
  host: string | null;
  /** 配置错误的安全文案；null 表示配置完整。 */
  error: string | null;
};

function normalizeBaseUrl(value: string): { baseUrl: string; host: string | null; error: string | null } {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed === "") {
    return { baseUrl: "", host: null, error: "MEMOS_BASE_URL 未配置" };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { baseUrl: "", host: null, error: "MEMOS_BASE_URL 不是合法 URL" };
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTNAMES.has(url.hostname))) {
    return {
      baseUrl: "",
      host: null,
      error: "MEMOS_BASE_URL 必须使用 https://（仅 localhost/127.0.0.1 允许 http）",
    };
  }
  return { baseUrl: trimmed, host: url.host, error: null };
}

function normalizeApiBasePath(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || !trimmed.startsWith("/")) {
    return "/api";
  }
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : "/";
}

export function resolveMemosConfig(input: MemosEnvInput): MemosConfig {
  const normalized = normalizeBaseUrl(input.MEMOS_BASE_URL ?? "");
  const pat = (input.MEMOS_PAT ?? "").trim();
  const webhookSecret = (input.MEMOS_WEBHOOK_SECRET ?? "").trim();
  const apiBasePath = normalizeApiBasePath(input.MEMOS_API_BASE_PATH ?? "/api");
  const missing: string[] = [];
  if (normalized.error !== null) {
    missing.push(normalized.error);
  }
  if (pat === "") {
    missing.push("MEMOS_PAT 未配置");
  }

  return {
    syncEnabled: input.MEMOS_SYNC_ENABLED === "true",
    configured: missing.length === 0,
    webhookConfigured: webhookSecret !== "",
    baseUrl: normalized.baseUrl,
    apiBasePath,
    pat,
    webhookSecret,
    host: normalized.host,
    error: missing.length === 0 ? null : missing.join("；"),
  };
}

export function memosConfigFromEnv(): MemosConfig {
  return resolveMemosConfig({
    MEMOS_SYNC_ENABLED: serverEnv.MEMOS_SYNC_ENABLED,
    MEMOS_BASE_URL: serverEnv.MEMOS_BASE_URL,
    MEMOS_API_BASE_PATH: serverEnv.MEMOS_API_BASE_PATH,
    MEMOS_PAT: serverEnv.MEMOS_PAT,
    MEMOS_WEBHOOK_SECRET: serverEnv.MEMOS_WEBHOOK_SECRET,
  });
}

/** 从 resource name 生成 Memos 网页深链。假设实例使用 `/m/{uid}`（部署文档注明）。 */
export function memosMemoWebUrl(config: MemosConfig, memosName: string): string | null {
  if (config.baseUrl === "") {
    return null;
  }
  const uid = memosName.slice(memosName.lastIndexOf("/") + 1);
  if (uid === "") {
    return null;
  }
  return `${config.baseUrl}/m/${encodeURIComponent(uid)}`;
}
