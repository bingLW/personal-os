import { APP_VERSION } from "@/lib/app-meta";
import { createRouteHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";

/**
 * GET /api/health — 真实健康检查。
 *
 * 设计约束（phase0-design.md §T09）：
 * 1. **不需要认证**：编排/探针没有会话，所以不能走 `withOwner`。
 * 2. 只做最轻的 DB 探测（`SELECT 1`），**不查业务表**——健康检查不该因为
 *    业务表为空/被删而误报。
 * 3. 失败返回 **503** `SERVICE_UNAVAILABLE`，响应体只有 `{code, message}`，
 *    绝不包含 SQL、连接串或堆栈。
 * 4. 仍然经过 `createRouteHandler`，保持"全项目唯一 catch 点"这条规则不破。
 *
 * 为什么用动态 `import()` 而不是顶部静态 import：
 * `DATABASE_URL` 指向不可写路径时，`new PrismaBetterSqlite3()` 可能在**模块求值阶段**
 * 就抛错。静态 import 的话整个路由模块加载失败，Next 只能回 500，探针拿到的是
 * "框架崩了"而不是"数据库不可用"。放进 try 里动态 import 才能如实降级为 503。
 */
export const dynamic = "force-dynamic";

const DB_PROBE_TIMEOUT_MS = 3000;

async function probeDatabase(): Promise<void> {
  const probe = async (): Promise<void> => {
    const { prisma } = await import("@/server/db/client");
    await prisma.$queryRaw`SELECT 1`;
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      probe(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error("数据库探测超时"));
        }, DB_PROBE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export const GET = createRouteHandler(async () => {
  try {
    await probeDatabase();
  } catch (error) {
    // cause 只进服务端日志，不会出现在响应体里
    throw AppError.serviceUnavailable("数据库不可用", error);
  }

  return ok({ status: "ok", db: "ok", version: APP_VERSION });
});
