import "server-only";
import { z } from "zod";

const serverEnvSchema = z.object({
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
});

/**
 * 服务端环境变量唯一读取入口。
 *
 * fail-fast：校验失败直接抛错，进程退出。绝不"配置不对但继续跑"。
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
