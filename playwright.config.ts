import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * E2E 配置。
 *
 * 三条硬约束：
 * 1. **不下载浏览器**：`channel: "chrome"` 直接用系统 Chrome（本机已装），
 *    避免 150MB+ 的 chromium 下载。
 * 2. **不碰开发库**：每次运行在 `os.tmpdir()` 下新建临时目录，`webServer` 启动前
 *    先用 `prisma migrate deploy` 建空库。
 * 3. `reuseExistingServer: false`：必须由本次运行自己起服务，否则可能连到
 *    一个配置完全不同的旧实例（比如指向真实库的那个）。
 *
 * 用 `next dev` 而不是 standalone：standalone 产物需要额外复制 `.next/static`
 * 与 `public`（见 Dockerfile），E2E 里没必要重复这套，dev 模式更省事。
 */

const E2E_PORT = 3400;
const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

const e2eDbDir = mkdtempSync(path.join(tmpdir(), "personal-os-e2e-"));
const e2eDatabaseUrl = `file:${path.join(e2eDbDir, "e2e.db")}`;

// 交给 globalTeardown 清理临时库
process.env.PERSONAL_OS_E2E_DB_DIR = e2eDbDir;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  // 一条串行链路（setup → dashboard → logout → login），必须单 worker
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  globalTeardown: "./tests/e2e/global-teardown.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: E2E_BASE_URL,
    channel: "chrome",
    viewport: { width: 1280, height: 900 },
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },

  webServer: {
    // 先建库再起服务：migrate deploy 对空库是幂等的
    command: `pnpm db:deploy && pnpm exec next dev -p ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      // 进程环境优先于 .env（Next 与 dotenv 都不会覆盖已存在的变量）
      DATABASE_URL: e2eDatabaseUrl,
      AUTH_SECRET: "e2e-only-secret-at-least-32-characters-long",
      APP_URL: E2E_BASE_URL,
      DEFAULT_TIMEZONE: "Asia/Shanghai",
      LOG_LEVEL: "warn",
      // AI 默认关闭的 E2E 固定跑关闭态，避免本机 .env 打开 AI 后用例环境漂移
      AI_ENABLED: "false",
      // 某些环境下注入的 NODE_OPTIONS 会干扰 Next dev，显式清空
      NODE_OPTIONS: "",
    },
  },
});
