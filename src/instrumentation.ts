/**
 * Next.js 启动钩子（Next 15+ 已稳定，无需 experimental 配置）。
 *
 * 目的：把环境变量校验提前到**进程启动期**。
 *
 * 背景：`src/lib/env.ts` 的 `serverEnv` 虽然在模块求值期就抛错，但 Next 的
 * Route Handler 是**按需加载**的——不 import env 的 `/api/health` 依然会返回 200，
 * 表现为"探活健康、认证全挂"。因此必须在服务起来之前主动校验一次。
 *
 * 本文件会被同时编译进 edge 与 nodejs 两个运行时，因此这里只做运行时分流，
 * 真正用到 `process.exit` 的逻辑放在 `instrumentation-node.ts`，避免
 * Turbopack 报 "A Node.js API is used (process.exit) ... not supported in the Edge Runtime"。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { validateEnvOrExit } = await import("./instrumentation-node");
  await validateEnvOrExit();
}
