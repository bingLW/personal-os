import { describe, expect, it } from "vitest";
import {
  BACKUP_DB_ENC_FILE,
  BACKUP_DB_FILE,
  BACKUP_FORMAT_ID,
  BACKUP_UPLOADS_DIR,
  BACKUP_VERSION,
  backupStamp,
  decryptDatabase,
  encryptDatabase,
  encryptionMetaMatches,
  parseBackupManifest,
  sha256Buffer,
  sqlitePathFromUrl,
  type BackupManifest,
} from "@/lib/backup/format";

const SHA = "a".repeat(64);

function manifest(overrides: Partial<BackupManifest> = {}): Record<string, unknown> {
  const base = {
    format: BACKUP_FORMAT_ID,
    version: BACKUP_VERSION,
    createdAt: "2026-12-06T00:00:00.000Z",
    appVersion: "0.1.0",
    database: {
      file: BACKUP_DB_FILE,
      sha256: SHA,
      bytes: 4096,
      counts: { owner: 1, projects: 0, tasks: 2 },
      integrityCheck: "ok",
    },
    uploads: { dir: BACKUP_UPLOADS_DIR, fileCount: 0 },
    encrypted: false,
    ...overrides,
  };
  return JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
}

describe("DATABASE_URL 路径解析", () => {
  it("接受绝对与相对 file: 路径，拒绝内存库与非 file 协议", () => {
    expect(sqlitePathFromUrl("file:/tmp/a.db")).toBe("/tmp/a.db");
    expect(sqlitePathFromUrl("file:./storage/a.db", "/repo")).toBe("/repo/storage/a.db");
    expect(() => sqlitePathFromUrl("file::memory:")).toThrow("内存数据库");
    expect(() => sqlitePathFromUrl("postgres://x")).toThrow("file:");
    expect(() => sqlitePathFromUrl("file:")).toThrow("缺少");
  });
});

describe("AES-256-GCM 加解密", () => {
  it("往返一致，manifest 参数可复算；错误口令与篡改都失败", () => {
    const plain = Buffer.from("SQLite 假数据".repeat(100), "utf8");
    const { data, meta } = encryptDatabase(plain, "correct-passphrase");
    expect(data.length).toBeGreaterThan(plain.length);

    const decrypted = decryptDatabase(data, "correct-passphrase");
    expect(decrypted.plain.equals(plain)).toBe(true);
    expect(encryptionMetaMatches(decrypted.meta, meta)).toBe(true);

    expect(() => decryptDatabase(data, "wrong-passphrase")).toThrow("口令错误或备份文件已损坏");

    const tampered = Buffer.from(data);
    const last = tampered.length - 1;
    tampered.writeUInt8(tampered.readUInt8(last) ^ 0xff, last);
    expect(() => decryptDatabase(tampered, "correct-passphrase")).toThrow("口令错误或备份文件已损坏");

    expect(() => decryptDatabase(Buffer.from("POSBACKUP1"), "x")).toThrow("不完整");
    expect(() =>
      decryptDatabase(Buffer.from(`NOT-A-BACKUP-${"0".repeat(60)}`), "x"),
    ).toThrow("不是 Personal OS 加密备份文件");
  });

  it("每次加密使用不同 salt/iv，但明文哈希相同", () => {
    const plain = Buffer.from("same");
    const a = encryptDatabase(plain, "pw");
    const b = encryptDatabase(plain, "pw");
    expect(a.meta.salt).not.toBe(b.meta.salt);
    expect(a.meta.iv).not.toBe(b.meta.iv);
    expect(sha256Buffer(plain)).toBe(sha256Buffer(decryptDatabase(b.data, "pw").plain));
  });
});

describe("manifest 校验", () => {
  it("合法清单通过；版本、哈希格式、加密一致性、未知字段都被拦截", () => {
    expect(parseBackupManifest(manifest()).database.file).toBe(BACKUP_DB_FILE);

    expect(() => parseBackupManifest({ ...manifest(), version: 2 })).toThrow();
    expect(() => parseBackupManifest(manifest({ database: { ...(manifest().database as object), sha256: "xyz" } } as never))).toThrow(
      "SHA-256",
    );

    const encryptedMissingMeta = manifest({
      encrypted: true,
      database: {
        file: BACKUP_DB_ENC_FILE,
        sha256: SHA,
        bytes: 1,
        counts: {},
        integrityCheck: "ok",
      },
    });
    expect(() => parseBackupManifest(encryptedMissingMeta)).toThrow("缺少加密参数");

    const plainWithMeta = manifest({
      encryption: { algorithm: "aes-256-gcm", kdf: "scrypt", salt: "s", iv: "i", tag: "t" },
    });
    expect(() => parseBackupManifest(plainWithMeta)).toThrow("不应带加密参数");

    expect(() => parseBackupManifest({ ...manifest(), extra: true })).toThrow();
    expect(() => parseBackupManifest(null)).toThrow("manifest.json 校验失败");
  });

  it("加密备份使用 .enc 文件名", () => {
    const encrypted = manifest({
      encrypted: true,
      database: {
        file: BACKUP_DB_ENC_FILE,
        sha256: SHA,
        bytes: 1,
        counts: { owner: 1 },
        integrityCheck: "ok",
      },
      encryption: { algorithm: "aes-256-gcm", kdf: "scrypt", salt: "s", iv: "i", tag: "t" },
    });
    expect(parseBackupManifest(encrypted).encrypted).toBe(true);
  });
});

describe("目录时间戳", () => {
  it("按指定时区生成固定格式", () => {
    const date = new Date("2026-12-06T02:03:04.000Z");
    expect(backupStamp(date, "Asia/Shanghai")).toBe("20261206-100304");
    expect(backupStamp(date, "UTC")).toBe("20261206-020304");
  });
});
