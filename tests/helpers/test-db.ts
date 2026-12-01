import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPrismaClient } from "@/server/db/client";

export type TestDatabase = {
  prisma: ReturnType<typeof createPrismaClient>;
  url: string;
  cleanup: () => Promise<void>;
};

/**
 * 创建隔离的临时 SQLite 库并跑 migration。
 *
 * 硬要求（phase0-design.md §8.2）：**绝不**连 `storage/personal-os.db`。
 * - 库文件放在 `os.tmpdir()` 下，测试结束整体删除
 * - 迁移通过 `prisma migrate deploy`（幂等、不生成新迁移）
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const url = `file:${dbPath}`;

  const env = { ...process.env, DATABASE_URL: url };
  // 同步执行：迁移必须在返回前完成
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env,
    stdio: "pipe",
  });

  const prisma = createPrismaClient(url);

  return {
    prisma,
    url,
    cleanup: async (): Promise<void> => {
      await prisma.$disconnect();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}
