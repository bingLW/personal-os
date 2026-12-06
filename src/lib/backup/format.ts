import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * 备份格式（phase3-design.md §5）。
 *
 * 本模块是纯函数：不读环境变量、不连数据库，脚本与单测共用。
 * 加密文件自包含头部（magic + salt + iv + tag），manifest 另存同一组参数的 base64，
 * 恢复时两侧交叉校验，避免拿错 manifest 配错文件。
 */

export const BACKUP_FORMAT_ID = "personal-os-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_DB_FILE = "personal-os.db";
export const BACKUP_DB_ENC_FILE = "personal-os.db.enc";
export const BACKUP_UPLOADS_DIR = "uploads";
export const BACKUP_MANIFEST_FILE = "manifest.json";

const ENCRYPTION_ALGORITHM = "aes-256-gcm";
const KDF = "scrypt";
const MAGIC = Buffer.from("POSBACKUP1", "ascii");
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES + TAG_BYTES;

export type EncryptionMeta = {
  algorithm: typeof ENCRYPTION_ALGORITHM;
  kdf: typeof KDF;
  salt: string;
  iv: string;
  tag: string;
};

const encryptionMetaSchema = z
  .object({
    algorithm: z.literal(ENCRYPTION_ALGORITHM),
    kdf: z.literal(KDF),
    salt: z.string().min(1),
    iv: z.string().min(1),
    tag: z.string().min(1),
  })
  .strict();

export const backupManifestSchema = z
  .object({
    format: z.literal(BACKUP_FORMAT_ID),
    version: z.literal(BACKUP_VERSION),
    createdAt: z.string().min(1),
    appVersion: z.string().min(1),
    database: z
      .object({
        file: z.string().min(1),
        sha256: z.string().regex(/^[0-9a-f]{64}$/, "SHA-256 必须是 64 位小写十六进制"),
        bytes: z.number().int().nonnegative(),
        counts: z.record(z.string(), z.number().int().nonnegative()),
        integrityCheck: z.literal("ok"),
      })
      .strict(),
    uploads: z
      .object({
        dir: z.string().min(1),
        fileCount: z.number().int().nonnegative(),
      })
      .strict(),
    encrypted: z.boolean(),
    encryption: encryptionMetaSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.encrypted) {
      if (value.encryption === undefined) {
        ctx.addIssue({ code: "custom", path: ["encryption"], message: "加密备份缺少加密参数" });
      }
      if (value.database.file !== BACKUP_DB_ENC_FILE) {
        ctx.addIssue({
          code: "custom",
          path: ["database", "file"],
          message: `加密备份的数据库文件名必须是 ${BACKUP_DB_ENC_FILE}`,
        });
      }
      return;
    }
    if (value.encryption !== undefined) {
      ctx.addIssue({ code: "custom", path: ["encryption"], message: "非加密备份不应带加密参数" });
    }
    if (value.database.file !== BACKUP_DB_FILE) {
      ctx.addIssue({
        code: "custom",
        path: ["database", "file"],
        message: `非加密备份的数据库文件名必须是 ${BACKUP_DB_FILE}`,
      });
    }
  });

export type BackupManifest = z.infer<typeof backupManifestSchema>;

export function parseBackupManifest(input: unknown): BackupManifest {
  const parsed = backupManifestSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.map(String).join(".") || "(根)"}: ${issue.message}`)
      .join("；");
    throw new Error(`manifest.json 校验失败：${detail}`);
  }
  if (parsed.data.version !== BACKUP_VERSION) {
    throw new Error(`不支持的备份版本：${parsed.data.version}`);
  }
  return parsed.data;
}

/**
 * 从 `DATABASE_URL` 解析 SQLite 文件绝对路径。
 * 拒绝 `:memory:` 与非 `file:` 协议；相对路径按当前工作目录解析。
 */
export function sqlitePathFromUrl(databaseUrl: string, cwd: string = process.cwd()): string {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error("DATABASE_URL 必须是 file: 开头的 SQLite 路径");
  }
  const raw = databaseUrl.slice("file:".length);
  if (raw === "") {
    throw new Error("DATABASE_URL 缺少数据库文件路径");
  }
  if (raw.startsWith(":memory:")) {
    throw new Error("不支持内存数据库的备份/恢复");
  }
  return path.isAbsolute(raw) ? raw : path.resolve(cwd, raw);
}

export function sha256Buffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function sha256File(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function keyFromPassphrase(passphrase: string, salt: Buffer): Buffer {
  if (passphrase.length === 0) {
    throw new Error("加密口令不能为空");
  }
  return scryptSync(passphrase, salt, KEY_BYTES);
}

export type EncryptedFile = { data: Buffer; meta: EncryptionMeta };

/** 加密明文数据库文件，返回自包含头部 + 密文的文件内容与 manifest 参数。 */
export function encryptDatabase(plain: Buffer, passphrase: string): EncryptedFile {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, keyFromPassphrase(passphrase, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    data: Buffer.concat([MAGIC, salt, iv, tag, ciphertext]),
    meta: {
      algorithm: ENCRYPTION_ALGORITHM,
      kdf: KDF,
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
    },
  };
}

export type DecryptedDatabase = { plain: Buffer; meta: EncryptionMeta };

/** 解密备份文件；口令错误或文件被篡改都会抛错（GCM 认证失败）。 */
export function decryptDatabase(file: Buffer, passphrase: string): DecryptedDatabase {
  if (file.length < HEADER_BYTES) {
    throw new Error("加密备份文件不完整");
  }
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("不是 Personal OS 加密备份文件");
  }
  let offset = MAGIC.length;
  const salt = file.subarray(offset, (offset += SALT_BYTES));
  const iv = file.subarray(offset, (offset += IV_BYTES));
  const tag = file.subarray(offset, (offset += TAG_BYTES));
  const ciphertext = file.subarray(offset);

  const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, keyFromPassphrase(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  let plain: Buffer;
  try {
    plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("解密失败：口令错误或备份文件已损坏");
  }
  return {
    plain,
    meta: {
      algorithm: ENCRYPTION_ALGORITHM,
      kdf: KDF,
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
    },
  };
}

export function encryptionMetaMatches(a: EncryptionMeta, b: EncryptionMeta): boolean {
  return (
    a.algorithm === b.algorithm && a.kdf === b.kdf && a.salt === b.salt && a.iv === b.iv && a.tag === b.tag
  );
}

const STAMP_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

/** 目录时间戳：`YYYYMMDD-HHmmss`，按给定时区生成。 */
export function backupStamp(date: Date, timeZone: string): string {
  let formatter = STAMP_FORMATTER_CACHE.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    STAMP_FORMATTER_CACHE.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(date);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? "00";
  return `${pick("year")}${pick("month")}${pick("day")}-${pick("hour")}${pick("minute")}${pick("second")}`;
}

/** 递归统计目录内普通文件数；目录不存在返回 0。 */
export function countFiles(dir: string): number {
  if (!fs.existsSync(dir)) {
    return 0;
  }
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      total += countFiles(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      total += 1;
    }
  }
  return total;
}
