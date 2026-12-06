/**
 * 恢复：`pnpm restore --from <备份目录> --yes [--skip-safety-backup] [--skip-uploads]`
 *
 * 要求**先停止服务**（脚本会用 BEGIN IMMEDIATE 试探，但无法发现空闲的活连接）。
 * 环境变量：DATABASE_URL、STORAGE_DIR、BACKUP_DIR、DEFAULT_TIMEZONE、
 * BACKUP_PASSPHRASE（加密备份必填）。
 */
import "dotenv/config";
import { runRestore } from "./lib/restore-run";

type CliOptions = {
  fromDir: string;
  confirm: boolean;
  skipSafetyBackup: boolean;
  skipUploads: boolean;
};

function parseArgs(argv: readonly string[]): CliOptions {
  let fromDir = "";
  let confirm = false;
  let skipSafetyBackup = false;
  let skipUploads = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--yes") {
      confirm = true;
    } else if (arg === "--skip-safety-backup") {
      skipSafetyBackup = true;
    } else if (arg === "--skip-uploads") {
      skipUploads = true;
    } else if (arg === "--from") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("--from 缺少目录参数");
      }
      fromDir = value;
      index += 1;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }

  if (fromDir === "") {
    throw new Error("必须指定 --from <备份目录>");
  }
  return { fromDir, confirm, skipSafetyBackup, skipUploads };
}

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} 未设置`);
  }
  return value;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const result = await runRestore({
    fromDir: options.fromDir,
    databaseUrl: required("DATABASE_URL"),
    uploadsDir: process.env.STORAGE_DIR?.trim() || "./storage/uploads",
    backupDir: process.env.BACKUP_DIR?.trim() || "./storage/backups",
    passphrase: process.env.BACKUP_PASSPHRASE,
    skipSafetyBackup: options.skipSafetyBackup,
    skipUploads: options.skipUploads,
    confirm: options.confirm,
    timeZone: process.env.DEFAULT_TIMEZONE?.trim() || "Asia/Shanghai",
  });

  const totalRows = Object.values(result.counts).reduce((sum, value) => sum + value, 0);
  console.log("restore ok");
  console.log(`rows=${totalRows} uploadsRestored=${result.uploadsRestored}`);
  console.log(`safetyBackup=${result.safetyBackupDir ?? "(skipped)"}`);
  console.log(`uploadsBeforeRestore=${result.uploadsBeforeRestoreDir ?? "(none)"}`);
}

main().catch((error: unknown) => {
  console.error("restore 失败:", error instanceof Error ? error.message : error);
  process.exit(1);
});
