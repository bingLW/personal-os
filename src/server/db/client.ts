import "server-only";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";
import { serverEnv } from "@/lib/env";

/**
 * 构造 Prisma 客户端。
 *
 * Prisma 7 强制 driver adapter（phase0-design.md §1.3 风险 8），
 * 不传 adapter 无法 `new PrismaClient()`。
 *
 * `createPrismaClient(url)` 供集成测试传入临时库路径使用；生产代码只 import `prisma`。
 */
export function createPrismaClient(databaseUrl: string = serverEnv.DATABASE_URL): PrismaClient {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  return new PrismaClient({
    adapter,
    log: serverEnv.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as { __personalOsPrisma?: PrismaClient };

/**
 * 全局单例：避免 Next dev 热重载产生多个连接实例。
 * **不要**从任何 Client Component 可达的文件里导出它（`server-only` 是第二道保险）。
 */
export const prisma: PrismaClient = globalForPrisma.__personalOsPrisma ?? createPrismaClient();

if (serverEnv.NODE_ENV !== "production") {
  globalForPrisma.__personalOsPrisma = prisma;
}
