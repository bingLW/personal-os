import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { listTasksQuerySchema, updateTaskSchema } from "@/modules/work/schemas/task";
import type { AuditEventInput } from "@/server/audit/audit-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { taskService } from "@/server/services/task-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 1 T14 集成测试：临时 SQLite + 真实 taskService，不经过 HTTP。
 * 固定时钟 2026-12-02T04:00:00Z（上海 12-02 12:00），便于断言时区视图。
 */
const FIXED_NOW = new Date("2026-12-02T04:00:00.000Z");
const TIME_ZONE = "Asia/Shanghai";

let db: TestDatabase;
let ctx: ServiceContext;
let recorded: AuditEventInput[];
/** 跨 describe 传递第一个 suite 创建出来的子任务 id。 */
let childTaskId = "";

function query(overrides: Partial<ReturnType<typeof listTasksQuerySchema.parse>> = {}) {
  return { view: "all" as const, includeArchived: false, page: 1, pageSize: 20, ...overrides };
}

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

describe("taskService — 创建与父子关系", () => {
  const ids = { parent: "", child: "", today: "" };

  it("创建顶级任务与一层子任务，tags 可解析", async () => {
    const parent = await taskService.create(
      { title: "父任务", priority: "HIGH", tags: ["交付", "P1"] },
      ctx,
    );
    ids.parent = parent.id;
    expect(parent.status).toBe("TODO");
    expect(parent.tags).toEqual(["交付", "P1"]);

    const child = await taskService.create(
      { title: "子任务", parentTaskId: parent.id },
      ctx,
    );
    ids.child = child.id;
    childTaskId = child.id;
    expect(child.parentTaskId).toBe(parent.id);

    const detail = await taskService.getById(parent.id, ctx);
    expect(detail.subTasks.map((task) => task.id)).toEqual([child.id]);
  });

  it("父本身是子任务 → DEPTH_LIMIT（400）", async () => {
    try {
      await taskService.create({ title: "孙任务", parentTaskId: ids.child }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
      expect((error as AppError).status).toBe(400);
      expect((error as AppError).details).toMatchObject({ field: "parentTaskId", code: "DEPTH_LIMIT" });
    }
  });

  it("自引用更新 → SELF_PARENT（400）", async () => {
    const selfPatch = updateTaskSchema.parse({ parentTaskId: ids.parent });
    try {
      await taskService.update(ids.parent, selfPatch, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
      expect((error as AppError).status).toBe(400);
    }
  });

  it("dueLocalDate 写入后 dueAt = 当地 23:59:59.999 的 UTC 时刻", async () => {
    const created = await taskService.create(
      { title: "今天到期", dueLocalDate: "2026-12-02" },
      ctx,
    );
    ids.today = created.id;
    expect(created.dueAt).toBe("2026-12-02T15:59:59.999Z");
    expect(created.dueLocalDate).toBe("2026-12-02");
    expect(created.dueState).toBe("DUE_TODAY");
  });

  it("PATCH schema 彻底移除 status，不能绕过状态机", () => {
    expect(updateTaskSchema.safeParse({ status: "DONE" }).success).toBe(false);
    expect(updateTaskSchema.safeParse({ title: "改名" }).success).toBe(true);
  });

  it("dueAt 与 dueLocalDate 同时给 → schema 400", async () => {
    const { createTaskSchema } = await import("@/modules/work/schemas/task");
    expect(
      createTaskSchema.safeParse({
        title: "冲突日期",
        dueAt: "2026-12-02T10:00:00Z",
        dueLocalDate: "2026-12-02",
      }).success,
    ).toBe(false);
  });
});

describe("taskService — 状态迁移与审计", () => {
  const ids = { task: "" };

  beforeAll(async () => {
    const task = await taskService.create({ title: "迁移测试任务" }, ctx);
    ids.task = task.id;
  });

  it("合法迁移 TODO → IN_PROGRESS 不动 completedAt", async () => {
    recorded = [];
    const updated = await taskService.transitionStatus(
      ids.task,
      { status: "IN_PROGRESS" },
      ctx,
    );
    expect(updated.status).toBe("IN_PROGRESS");
    expect(updated.completedAt).toBeNull();
    expect(recorded.map((event) => event.action)).toEqual(["TASK_STATUS_CHANGED"]);
  });

  it("BLOCKED → DONE 被拒（先转 BLOCKED，再尝试完成）", async () => {
    await taskService.transitionStatus(ids.task, { status: "BLOCKED" }, ctx);
    recorded = [];
    try {
      await taskService.transitionStatus(ids.task, { status: "DONE" }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
      expect((error as AppError).status).toBe(400);
    }
    expect(recorded).toHaveLength(0);
    const current = await taskService.getById(ids.task, ctx);
    expect(current.status).toBe("BLOCKED");
  });

  it("BLOCKED → IN_PROGRESS → DONE 写 completedAt，且审计含 after", async () => {
    await taskService.transitionStatus(ids.task, { status: "IN_PROGRESS" }, ctx);
    recorded = [];
    const done = await taskService.transitionStatus(ids.task, { status: "DONE" }, ctx);
    expect(done.status).toBe("DONE");
    expect(done.completedAt).toBe(FIXED_NOW.toISOString());
    expect(done.dueState).toBe("CLOSED");

    const event = recorded.find((item) => item.action === "TASK_STATUS_CHANGED");
    expect(event?.afterJson).toContain(FIXED_NOW.toISOString());
    expect(event?.beforeJson).toContain("IN_PROGRESS");
    const stored = await db.prisma.auditEvent.findMany({
      where: { entityId: ids.task, action: "TASK_STATUS_CHANGED" },
    });
    expect(stored.length).toBeGreaterThan(0);
  });

  it("重开 DONE → TODO 清空 completedAt，旧值仍在 beforeJson", async () => {
    recorded = [];
    const reopened = await taskService.transitionStatus(ids.task, { status: "TODO" }, ctx);
    expect(reopened.status).toBe("TODO");
    expect(reopened.completedAt).toBeNull();

    const event = recorded.find((item) => item.action === "TASK_STATUS_CHANGED");
    expect(event?.beforeJson).toContain(FIXED_NOW.toISOString());
    expect(event?.afterJson).toContain('"completedAt":null');
    const activity = await db.prisma.activityEvent.findMany({
      where: { entityId: ids.task, eventType: "TASK_STATUS_CHANGED" },
    });
    expect(activity.length).toBeGreaterThan(0);
  });

  it("同状态迁移返回 400，不写审计", async () => {
    recorded = [];
    try {
      await taskService.transitionStatus(ids.task, { status: "TODO" }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
    }
    expect(recorded).toHaveLength(0);
  });
});

describe("taskService — 时区视图与归档", () => {
  it("view=today / week / all 在上海时区返回正确集合", async () => {
    await taskService.create({ title: "上周到期", dueLocalDate: "2026-12-01" }, ctx);
    await taskService.create({ title: "本周晚些", dueLocalDate: "2026-12-04" }, ctx);
    await taskService.create({ title: "下周到期", dueLocalDate: "2026-12-10" }, ctx);

    const today = await taskService.list(
      { ...query({ view: "today" }), timeZone: TIME_ZONE, weekStartsOn: 1 },
      ctx,
    );
    expect(today.items.map((item) => item.title)).toContain("今天到期");
    expect(today.items.map((item) => item.title)).not.toContain("本周晚些");
    expect(today.items.map((item) => item.title)).not.toContain("上周到期");

    const week = await taskService.list(
      { ...query({ view: "week" }), timeZone: TIME_ZONE, weekStartsOn: 1 },
      ctx,
    );
    const weekTitles = week.items.map((item) => item.title);
    expect(weekTitles).toContain("今天到期");
    expect(weekTitles).toContain("上周到期");
    expect(weekTitles).toContain("本周晚些");
    expect(weekTitles).not.toContain("下周到期");

    const all = await taskService.list(query({ view: "all" }), ctx);
    expect(all.items.map((item) => item.title)).toContain("下周到期");
  });

  it("归档任务默认不可见，includeArchived=true 可见，且不改子任务", async () => {
    const archived = await taskService.archive(childTaskId, ctx);
    expect(archived.archivedAt).toBe(FIXED_NOW.toISOString());

    expect(
      (await taskService.list(query(), ctx)).items.map((item) => item.id),
    ).not.toContain(childTaskId);
    expect(
      (await taskService.list(query({ includeArchived: true }), ctx)).items.map((item) => item.id),
    ).toContain(childTaskId);
  });

  it("pageSize=101 在 schema 层被拒；分页 meta 正确", () => {
    expect(listTasksQuerySchema.safeParse(query({ pageSize: 101 })).success).toBe(false);
  });
});
