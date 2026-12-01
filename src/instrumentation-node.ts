/**
 * 仅在 nodejs 运行时执行的启动期校验。
 *
 * 为什么用 `process.exit(1)` 而不是只 `throw`：Next 会捕获 `register()` 抛出的异常，
 * 进程退出码不可靠，可能出现"打了错误日志但进程仍存活"，进而让编排/探活误判为健康。
 */
export async function validateEnvOrExit(): Promise<void> {
  try {
    // 只为触发 `src/lib/env.ts` 模块求值期的 fail-fast 校验
    await import("@/lib/env");
  } catch (error) {
    // 只输出 message：zod 的 fieldErrors 里只有字段名与提示，不含变量值
    // eslint-disable-next-line no-console
    console.error(error instanceof Error ? error.message : "环境变量校验失败，进程退出");
    process.exit(1);
  }
}
