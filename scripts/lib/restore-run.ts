import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BACKUP_DB_ENC_FILE,
  BACKUP_MANIFEST_FILE,
  backupStamp,
  countFiles,
  decryptDatabase,
  encryptionMetaMatches,
  parseBackupManifest,
  sha256Buffer,
  sha256File,
  sqlitePathFromUrl,
} from "../../src/lib/backup/format";
import { runBackup, type BackupResult } from "./backup-run";
import {
  COUNT_TABLES,
  assertDatabaseIdle,
  hasPrismaMigrations,
  integrityCheck,
  openSqlite,
  tableCounts,
  type TableCounts,
} from "./prisma-sqlite";

export type RestoreOptions = {
  fromDir: string;
  databaseUrl: string;
  uploadsDir: string;
  backupDir: string;
  passphrase?: string;
  skipSafetyBackup?: boolean;
  skipUploads?: boolean;
  confirm: boolean;
  now?: Date;
  timeZone?: string;
};

export type RestoreResult = {
  counts: TableCounts;
  safetyBackupDir: string | null;
  uploadsBeforeRestoreDir: string | null;
  uploadsRestored: boolean;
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
  throw new Error(`无法生成唯一目录：${base}`);
}

function countMismatches(expected: Record<string, number>, actual: TableCounts): string[] {
  const mismatches: string[] = [];
  for (const table of COUNT_TABLES) {
    if (expected[table] !== actual[table]) {
      mismatches.push(`${table}: manifest=${expected[table] ?? "缺失"} db=${actual[table]}`);
    }
  }
  return mismatches;
}

async function verifyDatabase(
  dbPath: string,
  expectedSha: string,
  expectedCounts: Record<string, number>,
): Promise<TableCounts> {
  if (sha256File(dbPath) !== expectedSha) {
    throw new Error("数据库 SHA-256 与 manifest 不一致，拒绝恢复");
  }
  const prisma = openSqlite(dbPath);
  try {
    await integrityCheck(prisma);
    if (!(await hasPrismaMigrations(prisma))) {
      throw new Error("备份库缺少已应用的 Prisma 迁移，拒绝恢复");
    }
    const counts = await tableCounts(prisma);
    const mismatches = countMismatches(expectedCounts, counts);
    if (mismatches.length > 0) {
      throw new Error(`备份库表计数与 manifest 不一致：${mismatches.join("；")}`);
    }
    return counts;
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * 执行恢复（phase3-design.md §5.2）。
 *
 * 顺序：校验 manifest/哈希/备份库 → 探测目标库空闲 → 安全备份 →
 * 替换数据库（删除 -wal/-shm）→ 替换 uploads → 复检。
 * 校验阶段失败不会触碰目标库。
 */
export async function runRestore(options: RestoreOptions): Promise<RestoreResult> {
  if (!options.confirm) {
    throw new Error("恢复是破坏性操作，必须显式加 --yes");
  }

  const fromDir = path.resolve(options.fromDir);
  const manifestPath = path.join(fromDir, BACKUP_MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`找不到备份清单：${manifestPath}`);
  }
  const manifest = parseBackupManifest(
    JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown,
  );

  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? "Asia/Shanghai";
  const targetPath = sqlitePathFromUrl(options.databaseUrl);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-restore-"));
  let stagedDb = "";

  try {
    let verifyPath = path.join(fromDir, manifest.database.file);
    if (manifest.encrypted) {
      const passphrase = options.passphrase?.trim() ?? "";
      if (passphrase === "") {
        throw new Error("备份已加密，请设置 BACKUP_PASSPHRASE 后再恢复");
      }
      if (manifest.database.file !== BACKUP_DB_ENC_FILE || manifest.encryption === undefined) {
        throw new Error("加密备份的 manifest 不完整");
      }
      const file = fs.readFileSync(verifyPath);
      const decrypted = decryptDatabase(file, passphrase);
      if (!encryptionMetaMatches(decrypted.meta, manifest.encryption)) {
        throw new Error("manifest 与加密文件头的参数不一致");
      }
      if (sha256Buffer(decrypted.plain) !== manifest.database.sha256) {
        throw new Error("解密后的数据库 SHA-256 与 manifest 不一致，拒绝恢复");
      }
      verifyPath = path.join(tmpDir, "verified.db");
      fs.writeFileSync(verifyPath, decrypted.plain);
    }

    // 备份库自身先验：哈希、完整性、迁移、计数。
    await verifyDatabase(verifyPath, manifest.database.sha256, manifest.database.counts);

    // 目标库必须已停止写入。
    await assertDatabaseIdle(targetPath);

    let safetyBackup: BackupResult | null = null;
    if (!options.skipSafetyBackup && fs.existsSync(targetPath)) {
      safetyBackup = await runBackup({
        databaseUrl: options.databaseUrl,
        uploadsDir: options.uploadsDir,
        backupDir: options.backupDir,
        now,
        timeZone,
        dirPrefix: "personal-os-safety",
      });
    }

    // 先落到目标同目录，再用 rename 原子替换。
    stagedDb = `${targetPath}.restore-staged`;
    fs.copyFileSync(verifyPath, stagedDb);
    fs.renameSync(stagedDb, targetPath);
    stagedDb = "";
    for (const suffix of ["-wal", "-shm"]) {
      fs.rmSync(`${targetPath}${suffix}`, { force: true });
    }

    // 恢复后复检：目标库必须可打开、完整、有迁移、计数一致。
    const restored = openSqlite(targetPath);
    let counts: TableCounts;
    try {
      await integrityCheck(restored);
      if (!(await hasPrismaMigrations(restored))) {
        throw new Error("恢复后的数据库缺少已应用的 Prisma 迁移");
      }
      counts = await tableCounts(restored);
    } finally {
      await restored.$disconnect();
    }
    const mismatches = countMismatches(manifest.database.counts, counts);
    if (mismatches.length > 0) {
      throw new Error(
        `恢复后计数与 manifest 不一致：${mismatches.join("；")}` +
          (safetyBackup === null ? "" : `；可用安全备份回滚：${safetyBackup.dir}`),
      );
    }

    let uploadsBeforeRestoreDir: string | null = null;
    const uploadsRestored = !options.skipUploads;
    if (uploadsRestored) {
      const backupUploads = path.resolve(fromDir, manifest.uploads.dir);
      if (!backupUploads.startsWith(`${fromDir}${path.sep}`)) {
        throw new Error("manifest 中的 uploads 路径越界，拒绝恢复");
      }
      if (fs.existsSync(options.uploadsDir)) {
        fs.mkdirSync(options.backupDir, { recursive: true });
        uploadsBeforeRestoreDir = uniqueDir(
          path.join(options.backupDir, `uploads-before-restore-${backupStamp(now, timeZone)}`),
        );
        fs.renameSync(options.uploadsDir, uploadsBeforeRestoreDir);
      }
      fs.mkdirSync(path.dirname(options.uploadsDir), { recursive: true });
      if (fs.existsSync(backupUploads)) {
        fs.cpSync(backupUploads, options.uploadsDir, { recursive: true });
      } else {
        fs.mkdirSync(options.uploadsDir, { recursive: true });
      }
      const expectedUploads = manifest.uploads.fileCount;
      const actualUploads = countFiles(options.uploadsDir);
      if (actualUploads !== expectedUploads) {
        throw new Error(
          `uploads 文件数不一致：manifest=${expectedUploads} 实际=${actualUploads}` +
            (uploadsBeforeRestoreDir === null
              ? ""
              : `；原 uploads 已移到 ${uploadsBeforeRestoreDir}`),
        );
      }
    }

    return {
      counts,
      safetyBackupDir: safetyBackup?.dir ?? null,
      uploadsBeforeRestoreDir,
      uploadsRestored,
    };
  } finally {
    if (stagedDb !== "") {
      fs.rmSync(stagedDb, { force: true });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
