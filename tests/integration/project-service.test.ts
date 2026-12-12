import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { listProjectsQuerySchema } from "@/modules/work/schemas/project";
import { AUDIT_ACTIONS, auditService, type AuditEventInput } from "@/server/audit/audit-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/**
 * Phase 1 T12 集成测试（phase1-design.md §8.2 / T12 验收 ①②）。
 *
 * 用临时 SQLite 库 + 真实 service，不经过 HTTP、不碰真实开发库。
 * 审计写入器注入成"内存记录 + 临时库落盘"，以便断言 beforeJson/afterJson。
 */
const FIXED_NOW = new Date("2026-12-02T04:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

let db: TestDatabase;
let ctx: ServiceContext;
let recorded: AuditEventInput[];

beforeAll(async () => {
  db = await createTestDatabase();
  recorded = [];
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: TIME_ZONE,
    now: FIXED_NOW,
    recordAudit: async (event: AuditEventInput): Promise<void> => {
      recorded.push(event);
      await db.prisma.auditEvent.create({
        data: {
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId,
          actor: event.actor ?? "OWNER",
          ...(event.beforeJson === undefined ? {} : { beforeJson: event.beforeJson }),
          ...(event.afterJson === undefined ? {} : { afterJson: event.afterJson }),
        },
      });
    },
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

/** 构造一个标准列表 query，避免每个用例重复写默认值。 */
function query(overrides: Partial<ReturnType<typeof listProjectsQuerySchema.parse>> = {}) {
  return {
    includeArchived: false,
    page: 1,
    pageSize: 20,
    ...overrides,
  };
}

describe("projectService — 创建与列表", () => {
  let alphaId = "";
  let betaId = "";
  let gammaId = "";

  it("create 返回 ProjectDto，派生的 xxxLocalDate 按 owner 时区计算", async () => {
    const created = await projectService.create(
      {
        name: "Alpha 项目",
        code: "ALPHA",
        clientName: "客户A",
        phase: "PRE_SALES",
        status: "ON_TRACK",
        plannedStartAt: new Date("2026-12-01T16:00:00.000Z"),
      },
      ctx,
    );

    alphaId = created.id;
    expect(created.code).toBe("ALPHA");
    expect(created.status).toBe("ON_TRACK");
    expect(created.plannedStartLocalDate).toBe("2026-12-02");
    expect(created.plannedStartAt).toBe("2026-12-01T16:00:00.000Z");
    expect(created.createdAt.endsWith("Z")).toBe(true);
  });

  it("可创建自定义 phase（不受 z.enum 白名单限制）", async () => {
    const custom = await projectService.create(
      { name: "Beta 项目", code: "BETA", phase: "客户自定义阶段", clientName: "客户B" },
      ctx,
    );
    betaId = custom.id;
    expect(custom.phase).toBe("客户自定义阶段");
  });

  it("第三个项目：同阶段、不同状态", async () => {
    const gamma = await projectService.create(
      { name: "Gamma 项目", code: "GAMMA", phase: "PRE_SALES", status: "AT_RISK" },
      ctx,
    );
    gammaId = gamma.id;
    expect(gamma.name).toBe("Gamma 项目");
  });

  it("list 带回分页 meta，所有时间字段是 ISO 字符串", async () => {
    const page = await projectService.list(query(), ctx);
    expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 3, totalPages: 1 });
    expect(page.items).toHaveLength(3);
    for (const item of page.items) {
      expect(typeof item.createdAt).toBe("string");
      expect(item.createdAt.endsWith("Z")).toBe(true);
      expect(item.archivedAt).toBeNull();
    }
    expect(gammaId).not.toBe("");
  });

  it("按 status / phase / clientName / q 筛选", async () => {
    await expect(projectService.list(query({ status: "ON_TRACK" }), ctx)).resolves.toMatchObject({
      meta: { total: 1 },
    });
    await expect(projectService.list(query({ phase: "PRE_SALES" }), ctx)).resolves.toMatchObject({
      meta: { total: 2 },
    });
    await expect(
      projectService.list(query({ clientName: "客户B" }), ctx),
    ).resolves.toMatchObject({ meta: { total: 1 } });
    await expect(projectService.list(query({ q: "Gamma" }), ctx)).resolves.toMatchObject({
      meta: { total: 1 },
    });
  });

  it("pageSize=101 在 schema 层被拒（对应 HTTP 400）", () => {
    expect(listProjectsQuerySchema.safeParse(query({ pageSize: 101 })).success).toBe(false);
  });

  it("空结果分页 meta 正确（total=0、totalPages=0）", async () => {
    const page = await projectService.list(query({ q: "绝对不存在的项目名" }), ctx);
    expect(page.items).toEqual([]);
    expect(page.meta.totalPages).toBe(0);
  });

  it("重名 code 抛 409 CONFLICT", async () => {
    try {
      await projectService.create({ name: "重复代号", code: "ALPHA" }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("CONFLICT");
      expect((error as AppError).status).toBe(409);
    }
  });

  it("不存在的 id 抛 404 NOT_FOUND", async () => {
    try {
      await projectService.getById("does-not-exist", ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect((error as AppError).code).toBe("NOT_FOUND");
      expect((error as AppError).status).toBe(404);
    }
  });

  it("id 在后面用例中保持有效", () => {
    expect([alphaId, betaId, gammaId].every((id) => id.length > 0)).toBe(true);
  });
});

describe("projectService — 更新、详情与归档", () => {
  const state: { projectId: string; taskId: string; raidId: string; logId: string } = {
    projectId: "",
    taskId: "",
    raidId: "",
    logId: "",
  };

  it("详情含子实体计数与最近 5 条，且都是空态", async () => {
    const created = await projectService.create({ name: "Detail 项目", code: "DETAIL" }, ctx);
    state.projectId = created.id;

    const detail = await projectService.getById(created.id, ctx);
    expect(detail.counts).toEqual({ tasks: 0, milestones: 0, raidItems: 0, workLogs: 0 });
    expect(detail.recentTasks).toEqual([]);
    expect(detail.recentMilestones).toEqual([]);
    expect(detail.recentRaidItems).toEqual([]);
    expect(detail.recentWorkLogs).toEqual([]);
  });

  it("status 变更写 PROJECT_STATUS_CHANGED 审计，before/after 只含 status", async () => {
    recorded = [];
    const updated = await projectService.update(state.projectId, { status: "AT_RISK" }, ctx);
    expect(updated.status).toBe("AT_RISK");

    const event = recorded.find((item) => item.action === "PROJECT_STATUS_CHANGED");
    expect(event).toBeDefined();
    expect(event?.entityType).toBe("Project");
    expect(event?.entityId).toBe(state.projectId);
    expect(event?.beforeJson).toBe(JSON.stringify({ status: "NOT_STARTED" }));
    expect(event?.afterJson).toBe(JSON.stringify({ status: "AT_RISK" }));
  });

  it("造子实体后，详情计数正确", async () => {
    const task = await db.prisma.task.create({
      data: { projectId: state.projectId, title: "子任务一" },
    });
    state.taskId = task.id;
    await db.prisma.milestone.create({
      data: { projectId: state.projectId, name: "里程碑一" },
    });
    const raid = await db.prisma.raidItem.create({
      data: { projectId: state.projectId, type: "RISK", title: "风险一", riskScoreOverride: 9 },
    });
    state.raidId = raid.id;
    const log = await db.prisma.workLog.create({
      data: {
        projectId: state.projectId,
        content: "一条工作日志",
        occurredAt: new Date("2026-12-01T02:00:00.000Z"),
      },
    });
    state.logId = log.id;

    const detail = await projectService.getById(state.projectId, ctx);
    expect(detail.counts).toEqual({ tasks: 1, milestones: 1, raidItems: 1, workLogs: 1 });
    expect(detail.recentTasks[0]?.title).toBe("子任务一");
    expect(detail.recentRaidItems[0]?.riskScoreOverride).toBe(9);
    expect(detail.recentWorkLogs[0]?.occurredLocalDate).toBe("2026-12-01");
  });

  it("archive 只改项目状态与 archivedAt，不级联子实体", async () => {
    recorded = [];
    const archived = await projectService.archive(state.projectId, ctx);
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.archivedAt).toBe(FIXED_NOW.toISOString());

    const event = recorded.find((item) => item.action === "PROJECT_ARCHIVED");
    expect(event?.entityType).toBe("Project");
    expect(event?.entityId).toBe(state.projectId);
    expect(event?.afterJson).toContain(FIXED_NOW.toISOString());

    const [task, raid, log] = await Promise.all([
      db.prisma.task.findUnique({ where: { id: state.taskId } }),
      db.prisma.raidItem.findUnique({ where: { id: state.raidId } }),
      db.prisma.workLog.findUnique({ where: { id: state.logId } }),
    ]);
    expect(task?.archivedAt).toBeNull();
    expect(raid?.id).toBe(state.raidId);
    expect(log?.id).toBe(state.logId);

    const detailAfter = await projectService.getById(state.projectId, ctx);
    expect(detailAfter.counts).toEqual({ tasks: 1, milestones: 1, raidItems: 1, workLogs: 1 });
  });

  it("归档后默认列表不可见，includeArchived=true 可见", async () => {
    await expect(projectService.list(query(), ctx)).resolves.toMatchObject({
      meta: { total: 3 },
    });
    await expect(
      projectService.list(query({ includeArchived: true }), ctx),
    ).resolves.toMatchObject({ meta: { total: 4 } });
  });

  it("重复归档幂等，不重复写审计", async () => {
    recorded = [];
    const again = await projectService.archive(state.projectId, ctx);
    expect(again.status).toBe("ARCHIVED");
    expect(recorded).toHaveLength(0);
  });

  it("PATCH status=ARCHIVED 会同步写 archivedAt 并写两条审计", async () => {
    recorded = [];
    const created = await projectService.create({ name: "Patch 归档项目" }, ctx);
    const patched = await projectService.update(created.id, { status: "ARCHIVED" }, ctx);
    expect(patched.status).toBe("ARCHIVED");
    expect(patched.archivedAt).toBe(FIXED_NOW.toISOString());

    const actions = recorded.map((event) => event.action);
    expect(actions).toContain("PROJECT_STATUS_CHANGED");
    expect(actions).toContain("PROJECT_ARCHIVED");
  });

  it("审计动作常量一次补齐 Phase 1 全部动作", () => {
    expect(auditService).toBeDefined();
    const expected = [
      "PROJECT_STATUS_CHANGED",
      "PROJECT_ARCHIVED",
      "TASK_STATUS_CHANGED",
      "TASK_ARCHIVED",
      "MILESTONE_DATE_CHANGED",
      "MILESTONE_COMPLETED",
      "RAID_STATUS_CHANGED",
      "RAID_CLOSED",
      "CAPTURE_CONVERTED",
      "CAPTURE_DELETED",
      // Phase 2：Learning（T27）
      "LEARNING_GOAL_STATUS_CHANGED",
      // Phase 2：复盘（T31）
      "DAILY_REVIEW_SAVED",
      "WEEKLY_REVIEW_SAVED",
      // Phase 4：受控 AI（T42–T44）
      "AI_SUGGESTION_GENERATED",
      "AI_DRAFT_GENERATED",
      "AI_RISKS_GENERATED",
      // Phase 5：日记同步与分析
      "DIARY_SYNC_COMPLETED",
      "DIARY_MIRROR_CLEARED",
      "DIARY_ANALYSIS_GENERATED",
    ] as const;
    for (const action of expected) {
      expect(AUDIT_ACTIONS).toContain(action);
    }
    expect(AUDIT_ACTIONS).toHaveLength(5 + expected.length);
  });
});
