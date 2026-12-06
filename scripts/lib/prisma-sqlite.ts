import fs from "node:fs";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../../src/generated/prisma/client";

/**
 * 备份/恢复脚本的 SQLite 访问层。
 *
 * 脚本不能 import `src/server/db/client.ts`（带 `server-only`），这里直接构造
 * Prisma 客户端；只做备份需要的只读计数、完整性检查与 `VACUUM INTO`。
 */

export type SqliteClient = PrismaClient;

export function openSqlite(filePath: string): SqliteClient {
  return new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${filePath}` }),
  });
}

/** 关键表计数：owner + 14 张业务表。manifest 用它做恢复后的横向核对。 */
export const COUNT_TABLES = [
  "owner",
  "projects",
  "quickCaptures",
  "tasks",
  "milestones",
  "raidItems",
  "workLogs",
  "exercises",
  "workoutSessions",
  "exerciseSets",
  "bodyMetrics",
  "learningGoals",
  "studySessions",
  "dailyReviews",
  "weeklyReviews",
] as const;

export type CountTable = (typeof COUNT_TABLES)[number];
export type TableCounts = Record<CountTable, number>;

export async function tableCounts(prisma: SqliteClient): Promise<TableCounts> {
  return {
    owner: await prisma.ownerAccount.count(),
    projects: await prisma.project.count(),
    quickCaptures: await prisma.quickCapture.count(),
    tasks: await prisma.task.count(),
    milestones: await prisma.milestone.count(),
    raidItems: await prisma.raidItem.count(),
    workLogs: await prisma.workLog.count(),
    exercises: await prisma.exercise.count(),
    workoutSessions: await prisma.workoutSession.count(),
    exerciseSets: await prisma.exerciseSet.count(),
    bodyMetrics: await prisma.bodyMetric.count(),
    learningGoals: await prisma.learningGoal.count(),
    studySessions: await prisma.studySession.count(),
    dailyReviews: await prisma.dailyReview.count(),
    weeklyReviews: await prisma.weeklyReview.count(),
  };
}

export async function integrityCheck(prisma: SqliteClient): Promise<"ok"> {
  const rows = await prisma.$queryRawUnsafe<Array<{ integrity_check: string }>>(
    "PRAGMA integrity_check",
  );
  const value = rows[0]?.integrity_check;
  if (value !== "ok") {
    throw new Error(`数据库完整性检查失败：${value ?? "无返回"}`);
  }
  return "ok";
}

export async function hasPrismaMigrations(prisma: SqliteClient): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<Array<{ count: bigint | number }>>(
    "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'",
  );
  const count = Number(rows[0]?.count ?? 0);
  if (count === 0) {
    return false;
  }
  const applied = await prisma.$queryRawUnsafe<Array<{ count: bigint | number }>>(
    "SELECT COUNT(*) AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL",
  );
  return Number(applied[0]?.count ?? 0) > 0;
}

/** 用 SQLite 一致性快照写备份，避免直接复制写入中的 .db / -wal。 */
export async function vacuumInto(prisma: SqliteClient, targetPath: string): Promise<void> {
  if (fs.existsSync(targetPath)) {
    throw new Error(`备份目标已存在，拒绝覆盖：${targetPath}`);
  }
  const escaped = targetPath.replace(/'/g, "''");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${escaped}'`);
}

/**
 * 恢复前探测目标库是否仍被占用。
 *
 * `BEGIN IMMEDIATE` 会立刻申请写锁：若其它连接持有写事务则失败。
 * 这只能发现"正在写"的活连接，不能替代"先停服务"的要求（文档已写明）。
 */
export async function assertDatabaseIdle(filePath: string): Promise<void> {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const prisma = openSqlite(filePath);
  try {
    await prisma.$executeRawUnsafe("PRAGMA busy_timeout = 0");
    try {
      await prisma.$executeRawUnsafe("BEGIN IMMEDIATE");
    } catch {
      throw new Error("目标数据库正被其它连接写入，请先停止服务再恢复");
    }
    await prisma.$executeRawUnsafe("ROLLBACK");
  } finally {
    await prisma.$disconnect();
  }
}
