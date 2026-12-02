import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { updateMilestoneSchema } from "@/modules/work/schemas/milestone";
import type { AuditEventInput } from "@/server/audit/audit-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";
import { projectService } from "@/server/services/project-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/** Phase 1 T16：三日期独立性、审计、归档项目拒绝。 */
const FIXED_NOW = new Date("2026-12-02T04:00:00.000Z");
const PLANNED = new Date("2026-12-10T01:00:00.000Z");
const FORECAST_1 = new Date("2026-12-11T01:00:00.000Z");
const FORECAST_2 = new Date("2026-12-12T01:00:00.000Z");
const FORECAST_3 = new Date("2026-12-13T01:00:00.000Z");
const COMPLETED = new Date("2026-12-09T01:00:00.000Z");

let db: TestDatabase;
let ctx: ServiceContext;
let recorded: AuditEventInput[];

beforeAll(async () => {
  db = await createTestDatabase();
  recorded = [];
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: "Asia/Shanghai",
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

describe("milestoneService — 三日期独立", () => {
  let projectId = "";
  let milestoneId = "";

  it("创建里程碑时写入 plannedAt 与 forecastAt", async () => {
    const project = await projectService.create({ name: "里程碑项目" }, ctx);
    projectId = project.id;
    const created = await milestoneService.create(
      { projectId, name: "上线验收", plannedAt: PLANNED, forecastAt: FORECAST_1 },
      ctx,
    );
    milestoneId = created.id;
    expect(created.plannedAt).toBe(PLANNED.toISOString());
    expect(created.forecastAt).toBe(FORECAST_1.toISOString());
    expect(created.completedAt).toBeNull();
    expect(created.plannedLocalDate).toBe("2026-12-10");
  });

  it("连续三次改 forecastAt，plannedAt 始终保持首次写入的值", async () => {
    for (const forecast of [FORECAST_2, FORECAST_3, FORECAST_1]) {
      const updated = await milestoneService.update(
        milestoneId,
        { forecastAt: forecast },
        ctx,
      );
      expect(updated.plannedAt).toBe(PLANNED.toISOString());
      expect(updated.forecastAt).toBe(forecast.toISOString());
      expect(updated.completedAt).toBeNull();
    }
  });

  it("每次日期变化都写 MILESTONE_DATE_CHANGED，before/after 只含 forecastAt", async () => {
    const events = recorded.filter((item) => item.action === "MILESTONE_DATE_CHANGED");
    expect(events).toHaveLength(3);
    for (const event of events) {
      expect(event.entityType).toBe("Milestone");
      expect(Object.keys(JSON.parse(event.beforeJson ?? "{}"))).toEqual(["forecastAt"]);
      expect(Object.keys(JSON.parse(event.afterJson ?? "{}"))).toEqual(["forecastAt"]);
    }
    expect(JSON.parse(events[2]?.afterJson ?? "{}").forecastAt).toBe(FORECAST_1.toISOString());
  });

  it("complete() 只写 completedAt + status，plan/forecast 原值不动", async () => {
    recorded = [];
    const completed = await milestoneService.complete(milestoneId, { completedAt: COMPLETED }, ctx);
    expect(completed.plannedAt).toBe(PLANNED.toISOString());
    expect(completed.forecastAt).toBe(FORECAST_1.toISOString());
    expect(completed.completedAt).toBe(COMPLETED.toISOString());
    expect(completed.status).toBe("ACHIEVED");
    expect(completed.completedLocalDate).toBe("2026-12-09");

    const events = recorded.filter((item) => item.action === "MILESTONE_COMPLETED");
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]?.afterJson ?? "{}")).toEqual({
      completedAt: COMPLETED.toISOString(),
      status: "ACHIEVED",
    });
  });

  it("三日期可同时非空", async () => {
    const detail = await milestoneService.getById(milestoneId, ctx);
    expect(detail.plannedAt).not.toBeNull();
    expect(detail.forecastAt).not.toBeNull();
    expect(detail.completedAt).not.toBeNull();
    const stored = await db.prisma.milestone.findUnique({ where: { id: milestoneId } });
    expect(stored?.plannedAt?.toISOString()).toBe(PLANNED.toISOString());
  });

  it("PATCH schema 拒绝 completedAt / status / projectId", () => {
    expect(updateMilestoneSchema.safeParse({ completedAt: COMPLETED.toISOString() }).success).toBe(false);
    expect(updateMilestoneSchema.safeParse({ status: "ACHIEVED" }).success).toBe(false);
    expect(updateMilestoneSchema.safeParse({ projectId }).success).toBe(false);
    expect(updateMilestoneSchema.safeParse({ forecastAt: FORECAST_2.toISOString() }).success).toBe(true);
  });

  it("归属已归档项目时创建 → 409 CONFLICT", async () => {
    await projectService.archive(projectId, ctx);
    try {
      await milestoneService.create({ projectId, name: "不该创建" }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("CONFLICT");
      expect((error as AppError).status).toBe(409);
    }
  });

  it("列表按项目 / 状态筛选且分页 meta 正确", async () => {
    const page = await milestoneService.list({ projectId, page: 1, pageSize: 20 }, ctx);
    expect(page.meta.total).toBe(1);
    expect(page.items[0]?.status).toBe("ACHIEVED");
    const statusPage = await milestoneService.list(
      { projectId, status: "NOT_STARTED", page: 1, pageSize: 20 },
      ctx,
    );
    expect(statusPage.meta.total).toBe(0);
  });
});
