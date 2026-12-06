import fs from "node:fs";
import path from "node:path";
import { APP_VERSION } from "../../src/lib/app-meta";
import {
  BACKUP_DB_ENC_FILE,
  BACKUP_DB_FILE,
  BACKUP_FORMAT_ID,
  BACKUP_MANIFEST_FILE,
  BACKUP_UPLOADS_DIR,
  BACKUP_VERSION,
  backupStamp,
  countFiles,
  encryptDatabase,
  sha256File,
  sqlitePathFromUrl,
  type BackupManifest,
} from "../../src/lib/backup/format";
import { integrityCheck, openSqlite, tableCounts, vacuumInto } from "./prisma-sqlite";

export type BackupOptions = {
  databaseUrl: string;
  uploadsDir: string;
  backupDir: string;
  passphrase?: string;
  now?: Date;
  timeZone?: string;
  /** 目录前缀；安全备份用 `personal-os-safety`。 */
  dirPrefix?: string;
};

export type BackupResult = {
  dir: string;
  encrypted: boolean;
  manifest: BackupManifest;
};

function uniqueDir(base: string): string {
  if (!fs.existsSync(base)) {
    return base;
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}-${index}`;
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`无法为备份生成唯一目录：${base}`);
}

/**
 * 执行一次备份（phase3-design.md §5.1）。
 *
 * 流程：VACUUM INTO 到临时目录 → 完整性检查 + 计数 → 复制 uploads →
 * 可选 AES-256-GCM 加密 → 写 manifest → 原子改名为最终目录。
 * 中途失败会删除临时目录，不会留下半成品。
 */
export async function runBackup(options: BackupOptions): Promise<BackupResult> {
  const sourcePath = sqlitePathFromUrl(options.databaseUrl);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`数据库文件不存在：${sourcePath}`);
  }

  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? "Asia/Shanghai";
  const stamp = backupStamp(now, timeZone);
  const prefix = options.dirPrefix ?? "personal-os";
  fs.mkdirSync(options.backupDir, { recursive: true });
  const finalDir = uniqueDir(path.join(options.backupDir, `${prefix}-${stamp}`));
  const tmpDir = fs.mkdtempSync(path.join(options.backupDir, `.tmp-${prefix}-`));

  try {
    const snapshotPath = path.join(tmpDir, BACKUP_DB_FILE);
    const source = openSqlite(sourcePath);
    try {
      await vacuumInto(source, snapshotPath);
    } finally {
      await source.$disconnect();
    }

    const snapshot = openSqlite(snapshotPath);
    let counts;
    try {
      await integrityCheck(snapshot);
      counts = await tableCounts(snapshot);
    } finally {
      await snapshot.$disconnect();
    }

    const uploadsTarget = path.join(tmpDir, BACKUP_UPLOADS_DIR);
    if (fs.existsSync(options.uploadsDir)) {
      if (!fs.statSync(options.uploadsDir).isDirectory()) {
        throw new Error(`STORAGE_DIR 不是目录：${options.uploadsDir}`);
      }
      fs.cpSync(options.uploadsDir, uploadsTarget, { recursive: true });
    } else {
      fs.mkdirSync(uploadsTarget, { recursive: true });
    }
    const uploadsCount = countFiles(uploadsTarget);

    const sha256 = sha256File(snapshotPath);
    const bytes = fs.statSync(snapshotPath).size;

    const passphrase = options.passphrase?.trim() ?? "";
    const encrypted = passphrase !== "";
    let databaseFile = BACKUP_DB_FILE;
    let encryption: BackupManifest["encryption"];
    if (encrypted) {
      const plain = fs.readFileSync(snapshotPath);
      const result = encryptDatabase(plain, passphrase);
      fs.writeFileSync(path.join(tmpDir, BACKUP_DB_ENC_FILE), result.data);
      fs.rmSync(snapshotPath);
      databaseFile = BACKUP_DB_ENC_FILE;
      encryption = result.meta;
    }

    const manifest: BackupManifest = {
      format: BACKUP_FORMAT_ID,
      version: BACKUP_VERSION,
      createdAt: now.toISOString(),
      appVersion: APP_VERSION,
      database: {
        file: databaseFile,
        sha256,
        bytes,
        counts,
        integrityCheck: "ok",
      },
      uploads: { dir: BACKUP_UPLOADS_DIR, fileCount: uploadsCount },
      encrypted,
      ...(encryption === undefined ? {} : { encryption }),
    };
    fs.writeFileSync(
      path.join(tmpDir, BACKUP_MANIFEST_FILE),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );

    fs.renameSync(tmpDir, finalDir);
    return { dir: finalDir, encrypted, manifest };
  } catch (error) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw error;
  }
}
