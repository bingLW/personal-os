/**
 * vitest 环境变量预置。
 *
 * `src/lib/env.ts` 在模块加载时就做 fail-fast 校验，因此测试进程必须先有合法的
 * `DATABASE_URL` / `AUTH_SECRET`。这里只放**假值**，任何测试都不得用它们连真实库。
 *
 * 注意：`NODE_ENV` 由 vitest 自动设为 `"test"`，且 `@types/node` 将其声明为只读，
 * 因此这里不重复赋值。
 */
process.env.APP_URL = "http://localhost:3000";
process.env.DATABASE_URL ??= "file:./storage/test-placeholder.db";
process.env.AUTH_SECRET ??= "test-only-auth-secret-0123456789abcdef0123456789abcdef";
process.env.LOG_LEVEL ??= "error";
