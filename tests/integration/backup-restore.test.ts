import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKUP_DB_ENC_FILE, BACKUP_DB_FILE, sqlitePathFromUrl } from "@/lib/backup/format";
import { runBackup } from "../../scripts/lib/backup-run";
import { runRestore } from "../../scripts/lib/restore-run";
import { openSqlite } from "../../scripts/lib/prisma-sqlite";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T38：临时库 + 临时 uploads 的备份 → 破坏 → 恢复演练；
 * 加密备份的错误口令不得覆盖目标库；CLI 退出码。
 */
let db: TestDatabase;
let workDir: string;
let backupDir: string;
let uploadsDir: string;

const NOW = new Date("2026-12-06T02:03:04.000Z");
const UPLOAD_NAME = "note.txt";

function freshClient() {
  return openSqlite(sqlitePathFromUrl(db.url));
}

async function wipeBusinessRows(): Promise<void> {
  const prisma = freshClient();
  try {
    await prisma.$transaction([
      prisma.exerciseSet.deleteMany(),
      prisma.bodyMetric.deleteMany(),
      prisma.studySession.deleteMany(),
      prisma.workoutSession.deleteMany(),
      prisma.exercise.deleteMany(),
      prisma.learningGoal.deleteMany(),
      prisma.workLog.deleteMany(),
      prisma.raidItem.deleteMany(),
      prisma.milestone.deleteMany(),
      prisma.task.deleteMany(),
      prisma.quickCapture.deleteMany(),
      prisma.project.deleteMany(),
      prisma.dailyReview.deleteMany(),
      prisma.weeklyReview.deleteMany(),
    ]);
  } finally {
    await prisma.$disconnect();
  }
}

async function counts(): Promise<{ projects: number; tasks: number; owner: number }> {
  const prisma = freshClient();
  try {
    return {
      owner: await prisma.ownerAccount.count(),
      projects: await prisma.project.count(),
      tasks: await prisma.task.count(),
    };
  } finally {
    await prisma.$disconnect();
  }
}

beforeAll(async () => {
  db = await createTestDatabase();

  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-os-backup-test-"));
  backupDir = path.join(workDir, "backups");
  uploadsDir = path.join(workDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, UPLOAD_NAME), "附件内容", "utf8");

  const prisma = freshClient();
  try {
    await prisma.ownerAccount.create({
      data: { email: "backup@example.com", passwordHash: "hash", timezone: "Asia/Shanghai" },
    });
    const project = await prisma.project.create({ data: { name: "备份项目", phase: "DELIVERY" } });
    await prisma.task.create({
      data: { projectId: project.id, title: "备份任务", priority: "HIGH", status: "TODO" },
    });
  } finally {
    await prisma.$disconnect();
  }
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
  fs.rmSync(workDir, { recursive: true, force: true });
});

describe("明文备份与恢复", () => {
  it("备份 → 清空 → 恢复：计数 / 关键字段 / uploads 一致，并留下安全备份", async () => {
    const backup = await runBackup({
      databaseUrl: db.url,
      uploadsDir,
      backupDir,
      now: NOW,
      timeZone: "Asia/Shanghai",
    });

    expect(backup.encrypted).toBe(false);
    expect(path.basename(backup.dir)).toBe("personal-os-20261206-100304");
    expect(fs.existsSync(path.join(backup.dir, BACKUP_DB_FILE))).toBe(true);
    expect(fs.existsSync(path.join(backup.dir, BACKUP_DB_ENC_FILE))).toBe(false);
    expect(backup.manifest.database.counts.owner).toBe(1);
    expect(backup.manifest.database.counts.projects).toBe(1);
    expect(backup.manifest.database.counts.tasks).toBe(1);
    expect(backup.manifest.uploads.fileCount).toBe(1);

    await wipeBusinessRows();
    fs.rmSync(uploadsDir, { recursive: true, force: true });
    expect((await counts()).projects).toBe(0);
    expect(fs.existsSync(path.join(uploadsDir, UPLOAD_NAME))).toBe(false);

    const restored = await runRestore({
      fromDir: backup.dir,
      databaseUrl: db.url,
      uploadsDir,
      backupDir,
      confirm: true,
      now: NOW,
      timeZone: "Asia/Shanghai",
    });

    expect(restored.counts).toEqual(backup.manifest.database.counts);
    expect(restored.safetyBackupDir).not.toBeNull();
    expect(fs.existsSync(restored.safetyBackupDir!)).toBe(true);
    expect(fs.readFileSync(path.join(uploadsDir, UPLOAD_NAME), "utf8")).toBe("附件内容");

    const prisma = freshClient();
    try {
      expect(await prisma.project.findFirstOrThrow()).toMatchObject({ name: "备份项目" });
      expect(await prisma.task.findFirstOrThrow()).toMatchObject({ title: "备份任务" });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("缺少 --yes 拒绝恢复，且不动目标库", async () => {
    const before = await counts();
    const backup = await runBackup({
      databaseUrl: db.url,
      uploadsDir,
      backupDir,
      now: NOW,
      timeZone: "Asia/Shanghai",
      dirPrefix: "personal-os-refuse",
    });
    await expect(
      runRestore({
        fromDir: backup.dir,
        databaseUrl: db.url,
        uploadsDir,
        backupDir,
        confirm: false,
      }),
    ).rejects.toThrow("--yes");
    expect(await counts()).toEqual(before);
  });
});

describe("加密备份与恢复", () => {
  it("设置口令后数据库文件加密；错误口令失败且不覆盖；正确口令可恢复", async () => {
    const before = await counts();
    const encrypted = await runBackup({
      databaseUrl: db.url,
      uploadsDir,
      backupDir,
      passphrase: "drill-passphrase",
      now: NOW,
      timeZone: "Asia/Shanghai",
    });

    expect(encrypted.encrypted).toBe(true);
    expect(encrypted.manifest.encryption?.algorithm).toBe("aes-256-gcm");
    expect(fs.existsSync(path.join(encrypted.dir, BACKUP_DB_ENC_FILE))).toBe(true);
    expect(fs.existsSync(path.join(encrypted.dir, BACKUP_DB_FILE))).toBe(false);

    await wipeBusinessRows();
    expect((await counts()).projects).toBe(0);

    await expect(
      runRestore({
        fromDir: encrypted.dir,
        databaseUrl: db.url,
        uploadsDir,
        backupDir,
        passphrase: "wrong-passphrase",
        confirm: true,
        now: NOW,
      }),
    ).rejects.toThrow("口令错误或备份文件已损坏");
    expect((await counts()).projects).toBe(0);

    await expect(
      runRestore({
        fromDir: encrypted.dir,
        databaseUrl: db.url,
        uploadsDir,
        backupDir,
        confirm: true,
        now: NOW,
      }),
    ).rejects.toThrow("BACKUP_PASSPHRASE");

    const restored = await runRestore({
      fromDir: encrypted.dir,
      databaseUrl: db.url,
      uploadsDir,
      backupDir,
      passphrase: "drill-passphrase",
      confirm: true,
      skipSafetyBackup: true,
      now: NOW,
    });
    expect(restored.counts).toMatchObject(before);
    expect(restored.safetyBackupDir).toBeNull();
  });
});

describe("CLI 退出码", () => {
  const tsxBin = path.join(process.cwd(), "node_modules", ".bin", "tsx");

  function cliEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      DATABASE_URL: db.url,
      STORAGE_DIR: uploadsDir,
      BACKUP_DIR: path.join(workDir, "cli-backups"),
      DEFAULT_TIMEZONE: "Asia/Shanghai",
      BACKUP_PASSPHRASE: "",
    };
  }

  it("pnpm backup 成功退出；restore 缺少 --yes 以非零码退出", () => {
    expect(fs.existsSync(tsxBin)).toBe(true);

    const output = execFileSync(tsxBin, ["scripts/backup.ts"], {
      cwd: process.cwd(),
      env: cliEnv(),
      encoding: "utf8",
    });
    expect(output).toContain("backup ok:");

    const cliBackupDir = path.join(workDir, "cli-backups");
    const [dir] = fs
      .readdirSync(cliBackupDir)
      .filter((name) => name.startsWith("personal-os-"))
      .sort();
    expect(dir).toBeDefined();

    let failed = false;
    try {
      execFileSync(tsxBin, ["scripts/restore.ts", "--from", path.join(cliBackupDir, dir!)], {
        cwd: process.cwd(),
        env: cliEnv(),
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (error) {
      failed = true;
      const stderr = String((error as { stderr?: string }).stderr ?? "");
      expect(stderr).toContain("--yes");
    }
    expect(failed).toBe(true);
  });
});
