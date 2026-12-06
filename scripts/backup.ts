/**
 * 备份：`pnpm backup`
 *
 * 环境变量：DATABASE_URL、STORAGE_DIR、BACKUP_DIR、DEFAULT_TIMEZONE、
 * 可选 BACKUP_PASSPHRASE（设置后数据库文件以 AES-256-GCM 加密）。
 *
 * 说明：脚本**不** import `src/lib/env.ts`（带 `server-only`），
 * 与 `scripts/db-check.ts` 同一处例外：直接读取所需环境变量。
 */
import "dotenv/config";
import { runBackup } from "./lib/backup-run";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} 未设置`);
  }
  return value;
}

async function main(): Promise<void> {
  const result = await runBackup({
    databaseUrl: required("DATABASE_URL"),
    uploadsDir: process.env.STORAGE_DIR?.trim() || "./storage/uploads",
    backupDir: process.env.BACKUP_DIR?.trim() || "./storage/backups",
    passphrase: process.env.BACKUP_PASSPHRASE,
    timeZone: process.env.DEFAULT_TIMEZONE?.trim() || "Asia/Shanghai",
  });

  const counts = result.manifest.database.counts;
  const totalRows = Object.values(counts).reduce((sum, value) => sum + value, 0);
  console.log(`backup ok: ${result.dir}`);
  console.log(
    `encrypted=${result.encrypted} tables=${Object.keys(counts).length} rows=${totalRows} uploads=${result.manifest.uploads.fileCount}`,
  );
  console.log(`sha256=${result.manifest.database.sha256}`);
}

main().catch((error: unknown) => {
  console.error("backup 失败:", error instanceof Error ? error.message : error);
  process.exit(1);
});
