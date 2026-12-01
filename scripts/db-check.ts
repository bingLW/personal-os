/**
 * 数据库连接自检：`pnpm db:check`
 *
 * 输出 `ok tables=<n> sqlite=<version>`，失败则退出码 1。
 *
 * 说明：本脚本**故意**不 import `src/lib/env.ts`——该模块带 `server-only`，
 * 在纯 Node（tsx）环境下会抛错。脚本不属于应用服务端代码，直接读 `DATABASE_URL`
 * 是这一处的最小例外（见 phase0-design.md §11.5 的意图：禁止应用代码裸读 env）。
 */
import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";

const EXPECTED_TABLES = 19;

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.trim() === "") {
    console.error("DATABASE_URL 未设置（请先 cp .env.example .env 并填写）");
    process.exit(1);
  }

  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    const tables = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_prisma%' ESCAPE '\\'
      ORDER BY name
    `;

    const versionRows = await prisma.$queryRaw<Array<{ version: string }>>`
      SELECT sqlite_version() AS version
    `;

    const names = tables.map((row) => row.name);
    const version = versionRows[0]?.version ?? "unknown";

    if (names.length === 0) {
      console.error("数据库中没有业务表，请先运行 pnpm db:migrate");
      process.exit(1);
    }

    console.log(`ok tables=${names.length} sqlite=${version}`);
    console.log(`tables: ${names.join(", ")}`);

    if (names.length !== EXPECTED_TABLES) {
      console.warn(
        `warning: 期望 ${EXPECTED_TABLES} 张表，实际 ${names.length} 张（如为有意变更请更新 EXPECTED_TABLES）`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("db:check 失败:", error instanceof Error ? error.message : error);
  process.exit(1);
});
