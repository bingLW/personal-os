import "server-only";
import { z } from "zod";

/** 允许在 production 下使用 `http://` 的主机（本机 `next start` / 容器内探活）。 */
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * 生产环境 `APP_URL` 的定向校验：必须是 `https://`，但**放行** localhost/127.0.0.1。
 *
 * 不能写成"production 一律要求 https"：Next 在 `next start` / standalone 下会把
 * `NODE_ENV` 自动置为 `production`，本机 `http://localhost:3000` 会直接起不来。
 *
 * @returns 错误文案；合法时返回 `null`。
 */
export function productionAppUrlError(nodeEnv: string, appUrl: string): string | null {
  if (nodeEnv !== "production") {
    return null;
  }

  let url: URL;
  try {
    url = new URL(appUrl);
  } catch {
    // URL 格式本身由 `z.url()` 负责，这里不重复报错
    return null;
  }

  if (url.protocol === "https:") {
    return null;
  }
  if (LOCAL_HOSTNAMES.has(url.hostname)) {
    return null;
  }

  return "生产环境 APP_URL 必须使用 https://（仅 localhost/127.0.0.1 允许 http）";
}

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z.url().default("http://localhost:3000"),
    DATABASE_URL: z.string().min(1),
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET 必须至少 32 个字符"),
    SETUP_TOKEN: z.string().min(16).optional(),
    STORAGE_DIR: z.string().default("./storage/uploads"),
    BACKUP_DIR: z.string().default("./storage/backups"),
    DEFAULT_TIMEZONE: z.string().default("Asia/Shanghai"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    AI_ENABLED: z.enum(["true", "false"]).default("false"),
    // Phase 4：AI 全部可选；空字符串等价于未配置，由 `resolveAiConfig` 判定。
    AI_BASE_URL: z.string().default(""),
    AI_API_KEY: z.string().default(""),
    AI_MODEL: z.string().default(""),
    AI_TIMEOUT_MS: z.preprocess(
      (value) => (value === "" || value === undefined ? undefined : value),
      z.coerce
        .number()
        .int("AI_TIMEOUT_MS 必须是整数")
        .min(1000, "AI_TIMEOUT_MS 不能小于 1000")
        .max(120000, "AI_TIMEOUT_MS 不能大于 120000")
        .default(20000),
    ),
    // Phase 5 日记：默认全部关闭；空字符串等价于未配置。
    MEMOS_SYNC_ENABLED: z.enum(["true", "false"]).default("false"),
    MEMOS_BASE_URL: z.string().default(""),
    MEMOS_API_BASE_PATH: z
      .string()
      .default("/api")
      .refine((value) => value === "/" || /^\/[^\s]*[^/\s]$/.test(value), {
        message: "MEMOS_API_BASE_PATH 必须以 / 开头且不能以 / 结尾",
      }),
    MEMOS_PAT: z.string().default(""),
    MEMOS_WEBHOOK_SECRET: z.string().default(""),
    DIARY_AI_ENABLED: z.enum(["true", "false"]).default("false"),
    DIARY_AI_CONTEXT_MAX_CHARS: z.preprocess(
      (value) => (value === "" || value === undefined ? undefined : value),
      z.coerce
        .number()
        .int("DIARY_AI_CONTEXT_MAX_CHARS 必须是整数")
        .min(2000, "DIARY_AI_CONTEXT_MAX_CHARS 不能小于 2000")
        .max(200000, "DIARY_AI_CONTEXT_MAX_CHARS 不能大于 200000")
        .default(60000),
    ),
    DIARY_AUTO_ANALYSIS_ENABLED: z.enum(["true", "false"]).default("false"),
    DIARY_JOB_SECRET: z.string().default(""),
    // Phase C MCP：协议端点默认关闭；Origin allowlist 为空 = 拒绝所有跨源浏览器请求。
    MCP_SERVER_ENABLED: z.enum(["true", "false"]).default("false"),
    MCP_ALLOWED_ORIGINS: z.string().default(""),
    // Phase F 加固：限流 / 超时 / 审计保留期（带默认值，未配置不影响功能）。
    MCP_RATE_LIMIT_PER_MINUTE: z.coerce
      .number()
      .int("MCP_RATE_LIMIT_PER_MINUTE 必须是整数")
      .min(1, "MCP_RATE_LIMIT_PER_MINUTE 不能小于 1")
      .max(10_000, "MCP_RATE_LIMIT_PER_MINUTE 不能大于 10000")
      .default(60),
    MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE: z.coerce
      .number()
      .int("MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE 必须是整数")
      .min(1, "MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE 不能小于 1")
      .max(10_000, "MCP_HEAVY_TOOL_RATE_LIMIT_PER_MINUTE 不能大于 10000")
      .default(20),
    MCP_TOOL_TIMEOUT_MS: z.coerce
      .number()
      .int("MCP_TOOL_TIMEOUT_MS 必须是整数")
      .min(100, "MCP_TOOL_TIMEOUT_MS 不能小于 100")
      .max(300_000, "MCP_TOOL_TIMEOUT_MS 不能大于 300000")
      .default(15_000),
    MCP_AUDIT_RETENTION_DAYS: z.coerce
      .number()
      .int("MCP_AUDIT_RETENTION_DAYS 必须是整数")
      .min(1, "MCP_AUDIT_RETENTION_DAYS 不能小于 1")
      .max(3650, "MCP_AUDIT_RETENTION_DAYS 不能大于 3650")
      .default(90),
  })
  .superRefine((value, ctx) => {
    const message = productionAppUrlError(value.NODE_ENV, value.APP_URL);
    if (message !== null) {
      ctx.addIssue({ code: "custom", path: ["APP_URL"], message });
    }
  });

/**
 * 服务端环境变量唯一读取入口。
 *
 * fail-fast：校验失败直接抛错。真正的"进程退出"由 `src/instrumentation.ts` 保证
 * （Next 按需加载模块，仅靠这里抛错不足以在启动期终止进程）。
 * 注意 `SETUP_TOKEN` 留空字符串时会被视为"未设置"（见下方预处理）。
 */
function parseServerEnv() {
  const raw: Record<string, string | undefined> = { ...process.env };
  // 空字符串等价于未设置：`SETUP_TOKEN=` 在 .env 里是常见写法，不应导致校验失败。
  if (raw.SETUP_TOKEN !== undefined && raw.SETUP_TOKEN.trim() === "") {
    delete raw.SETUP_TOKEN;
  }

  const parsed = serverEnvSchema.safeParse(raw);
  if (!parsed.success) {
    // 启动即失败，不允许"配置不对但继续跑"
    throw new Error(`环境变量校验失败: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  return parsed.data;
}

export const serverEnv = parseServerEnv();

export const isProduction = serverEnv.NODE_ENV === "production";
export const isTest = serverEnv.NODE_ENV === "test";
