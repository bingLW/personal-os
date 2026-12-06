import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UTF8_BOM } from "@/modules/export/csv";
import {
  buildCsvExport,
  buildJsonExport,
  buildMarkdownExport,
  exportFileStamp,
} from "@/server/services/export-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T36 导出：多域数据 → JSON 结构与敏感字段排除；CSV 行数/表头；空库合法结构。
 * 全部使用临时 SQLite，不碰开发库。
 */
let db: TestDatabase;
let ctx: ServiceContext;
let ownerId: string;

const NOW = new Date("2026-12-06T02:03:04.000Z");

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: "Asia/Shanghai",
    now: NOW,
  });

  const owner = await db.prisma.ownerAccount.create({
    data: {
      email: "export-test@example.com",
      passwordHash: "super-secret-hash-should-never-export",
      displayName: "导出测试",
      timezone: "Asia/Shanghai",
    },
  });
  ownerId = owner.id;

  const project = await db.prisma.project.create({
    data: { name: "导出项目 A", phase: "DEPLOYMENT", status: "ON_TRACK" },
  });
  const capture = await db.prisma.quickCapture.create({
    data: {
      clientCaptureId: randomUUID(),
      rawText: "含逗号, 与\n换行的原文",
      domain: "WORK",
      occurredAt: NOW,
      source: "PWA_OFFLINE",
      status: "PENDING_TRIAGE",
      projectId: project.id,
      suggestionJson: '{"ai":"建议内容不应导出"}',
    },
  });
  const task = await db.prisma.task.create({
    data: {
      projectId: project.id,
      title: "父任务",
      status: "IN_PROGRESS",
      priority: "HIGH",
      dueAt: NOW,
      tagsJson: '["交付","联调"]',
      sourceCaptureId: capture.id,
    },
  });
  await db.prisma.task.create({
    data: { projectId: project.id, parentTaskId: task.id, title: "子任务" },
  });
  await db.prisma.milestone.create({
    data: { projectId: project.id, name: "验收里程碑", status: "ACHIEVED", completedAt: NOW },
  });
  await db.prisma.raidItem.create({
    data: {
      projectId: project.id,
      type: "RISK",
      title: "导出风险",
      severity: "HIGH",
      likelihood: "MEDIUM",
      status: "OPEN",
      relatedTaskId: task.id,
    },
  });
  await db.prisma.workLog.create({
    data: { projectId: project.id, occurredAt: NOW, category: "MEETING", content: "导出日志" },
  });
  const exercise = await db.prisma.exercise.create({ data: { name: "深蹲" } });
  const session = await db.prisma.workoutSession.create({
    data: { workoutType: "STRENGTH", occurredAt: NOW, durationMinutes: 45 },
  });
  await db.prisma.exerciseSet.create({
    data: {
      sessionId: session.id,
      exerciseId: exercise.id,
      exerciseNameSnapshot: "深蹲",
      setOrder: 1,
      weight: 60,
      weightUnit: "kg",
      reps: 5,
    },
  });
  await db.prisma.bodyMetric.create({
    data: { metricType: "WEIGHT", value: 70.5, unit: "kg", measuredAt: NOW },
  });
  const goal = await db.prisma.learningGoal.create({
    data: { title: "英语口语", subject: "英语", status: "IN_PROGRESS" },
  });
  await db.prisma.studySession.create({
    data: {
      goalId: goal.id,
      occurredAt: NOW,
      durationMinutes: 30,
      content: "跟读练习",
      resource: "播客第 3 集",
    },
  });
  await db.prisma.dailyReview.create({
    data: { localDate: "2026-12-05", timezone: "Asia/Shanghai", finalText: "日复盘正文" },
  });
  await db.prisma.weeklyReview.create({
    data: {
      weekStartLocalDate: "2026-12-01",
      timezone: "Asia/Shanghai",
      factsJson: '{"tasks":2}',
      finalText: "周复盘正文",
    },
  });
  await db.prisma.auditEvent.create({
    data: { action: "TEST", entityType: "Project", entityId: project.id },
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

describe("buildJsonExport — 结构与安全边界", () => {
  it("包含全部业务表，日期可序列化为 ISO，且不含密码 / 会话 / 审计 / AI 建议", async () => {
    const payload = await buildJsonExport(ownerId, ctx);

    expect(payload.format).toBe("personal-os-export");
    expect(payload.version).toBe(1);
    expect(payload.exportedAt).toBe(NOW.toISOString());
    expect(payload.timezone).toBe("Asia/Shanghai");

    expect(payload.data.projects).toHaveLength(1);
    expect(payload.data.quickCaptures).toHaveLength(1);
    expect(payload.data.tasks).toHaveLength(2);
    expect(payload.data.milestones).toHaveLength(1);
    expect(payload.data.raidItems).toHaveLength(1);
    expect(payload.data.workLogs).toHaveLength(1);
    expect(payload.data.exercises).toHaveLength(1);
    expect(payload.data.workoutSessions).toHaveLength(1);
    expect(payload.data.exerciseSets).toHaveLength(1);
    expect(payload.data.bodyMetrics).toHaveLength(1);
    expect(payload.data.learningGoals).toHaveLength(1);
    expect(payload.data.studySessions).toHaveLength(1);
    expect(payload.data.dailyReviews).toHaveLength(1);
    expect(payload.data.weeklyReviews).toHaveLength(1);

    expect(payload.data.owner?.email).toBe("export-test@example.com");
    expect(payload.data.owner).not.toHaveProperty("passwordHash");
    expect(payload.data.quickCaptures[0]).not.toHaveProperty("suggestionJson");
    expect(payload.data.quickCaptures[0]?.source).toBe("PWA_OFFLINE");
    // tagsJson 按原字符串保留，不解析再序列化。
    expect(payload.data.tasks.find((task) => task.title === "父任务")?.tagsJson).toBe(
      '["交付","联调"]',
    );

    const text = JSON.stringify(payload);
    expect(text).not.toContain("super-secret-hash-should-never-export");
    expect(text).not.toContain("建议内容不应导出");
    expect(text).not.toContain("TEST");
    expect(text).toContain(NOW.toISOString());
  });
});

describe("buildCsvExport — 单数据集", () => {
  it("CSV 带 BOM、中文表头、每行一条记录，原文中的逗号与换行被正确引用", async () => {
    const tasks = await buildCsvExport("tasks", ctx);
    expect(tasks.filename).toMatch(/^personal-os-tasks-\d{8}-\d{6}\.csv$/);
    expect(tasks.content.startsWith(UTF8_BOM)).toBe(true);
    expect(tasks.content).toContain("标题,项目,父任务,状态,优先级");
    // 表头 + 2 条任务，末尾还有一个换行。
    expect(tasks.content.split("\r\n")).toHaveLength(4);

    const captures = await buildCsvExport("captures", ctx);
    expect(captures.content).toContain("离线同步");
    expect(captures.content).toContain('"含逗号, 与\n换行的原文"');
    expect(captures.content).not.toContain("建议内容不应导出");
  });

  it("文件名时间戳按 owner 时区生成", () => {
    expect(exportFileStamp(NOW, "Asia/Shanghai")).toBe("20261206-100304");
    expect(exportFileStamp(NOW, "UTC")).toBe("20261206-020304");
  });
});

describe("buildMarkdownExport — 摘要", () => {
  it("摘要含计数、项目与复盘分区，最近记录受上限约束", async () => {
    const file = await buildMarkdownExport(ctx);
    expect(file.filename).toMatch(/^personal-os-summary-\d{8}-\d{6}\.md$/);
    expect(file.content).toContain("# Personal OS 数据摘要");
    expect(file.content).toContain("| 项目 | 1 |");
    expect(file.content).toContain("| 任务 | 2 |");
    expect(file.content).toContain("### 项目");
    expect(file.content).toContain("导出项目 A");
    expect(file.content).toContain("### 日复盘（最近 30 条）");
    expect(file.content).toContain("日复盘正文");
    expect(file.content).toContain("周复盘正文");
  });
});

describe("空库导出", () => {
  it("空库也导出合法结构：所有键存在、数组为空", async () => {
    const empty = await createTestDatabase();
    try {
      const emptyCtx = createServiceContext({ prisma: empty.prisma, timeZone: "UTC", now: NOW });
      const payload = await buildJsonExport("no-owner", emptyCtx);
      expect(payload.data.owner).toBeNull();
      for (const value of Object.values(payload.data)) {
        if (value === null) continue;
        expect(Array.isArray(value)).toBe(true);
        expect(value).toHaveLength(0);
      }
      const csv = await buildCsvExport("projects", emptyCtx);
      expect(csv.content.split("\r\n")).toHaveLength(2);
    } finally {
      await empty.cleanup();
    }
  });
});

describe("GET /api/export — 未登录拒绝", () => {
  it("无 Cookie 返回 401 + UNAUTHENTICATED", async () => {
    const { GET } = await import("@/app/api/export/route");
    const request = new NextRequest("http://localhost:3000/api/export?format=json");
    const response = await GET(request, {});
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });
});
