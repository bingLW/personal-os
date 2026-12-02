import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { createRaidSchema } from "@/modules/work/schemas/raid";
import type { AuditEventInput } from "@/server/audit/audit-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";
import { raidService } from "@/server/services/raid-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/** Phase 1 T17：四类 RAID、非 RISK 拒评分、override 人工依据、关闭审计。 */
const FIXED_NOW = new Date("2026-12-02T04:00:00.000Z");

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

describe("raidService — 四类与评分", () => {
  const ids = { risk: "", overridden: "", issue: "", assumption: "", dependency: "" };

  it("四类均可创建", async () => {
    const risk = await raidService.create(
      { type: "RISK", title: "风险一", severity: "HIGH", likelihood: "MEDIUM" },
      ctx,
    );
    ids.risk = risk.id;
    expect(risk.risk?.score).toBe(6);
    expect(risk.risk?.band).toBe("MEDIUM");
    expect(risk.risk?.basis.length).toBeGreaterThan(0);

    for (const [type, key] of [
      ["ISSUE", "issue"],
      ["ASSUMPTION", "assumption"],
      ["DEPENDENCY", "dependency"],
    ] as const) {
      const created = await raidService.create(
        { type, title: `记录-${type}`, severity: "CRITICAL" },
        ctx,
      );
      ids[key] = created.id;
      expect(created.risk).toBeNull();
    }
  });

  it("override 作为最终 score，basis 写明人工调整且保留公式分", async () => {
    const created = await raidService.create(
      {
        type: "RISK",
        title: "人工调整风险",
        severity: "HIGH",
        likelihood: "MEDIUM",
        riskScoreOverride: 11,
      },
      ctx,
    );
    ids.overridden = created.id;
    expect(created.riskScoreOverride).toBe(11);
    expect(created.risk?.score).toBe(11);
    expect(created.risk?.band).toBe("CRITICAL");
    expect(created.risk?.formulaScore).toBe(6);
    expect(created.risk?.overridden).toBe(true);
    expect(created.risk?.basis).toContain("人工调整 11");
    expect(created.risk?.basis).toContain("公式分 6");
    expect(created.risk?.basis.length).toBeGreaterThan(0);
  });

  it("非 RISK 传 likelihood / override → schema 400", () => {
    expect(
      createRaidSchema.safeParse({ type: "ISSUE", title: "非法", likelihood: "HIGH" }).success,
    ).toBe(false);
    expect(
      createRaidSchema.safeParse({ type: "ASSUMPTION", title: "非法", riskScoreOverride: 9 }).success,
    ).toBe(false);
  });

  it("非 RISK 更新时传评分字段 → service 400", async () => {
    try {
      await raidService.update(ids.issue, { likelihood: "HIGH" }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("VALIDATION_FAILED");
      expect((error as AppError).status).toBe(400);
    }
  });

  it("RISK 缺 likelihood 且无 override → risk 为 null（不套用评分）", async () => {
    const created = await raidService.create(
      { type: "RISK", title: "信息不足的风险", severity: "HIGH" },
      ctx,
    );
    expect(created.risk).toBeNull();
  });

  it("四类型筛选正确，status / severity / q 组合筛选生效", async () => {
    for (const type of ["RISK", "ISSUE", "ASSUMPTION", "DEPENDENCY"] as const) {
      const page = await raidService.list({ type, page: 1, pageSize: 20 }, ctx);
      expect(page.meta.total).toBeGreaterThan(0);
      expect(page.items.every((item) => item.type === type)).toBe(true);
    }
    const severityPage = await raidService.list({ severity: "HIGH", page: 1, pageSize: 20 }, ctx);
    expect(severityPage.items.map((item) => item.title)).toContain("风险一");
    const qPage = await raidService.list({ q: "人工调整", page: 1, pageSize: 20 }, ctx);
    expect(qPage.meta.total).toBe(1);
  });

  it("归档项目创建 RAID → 409", async () => {
    const project = await projectService.create({ name: "归档 RAID 项目" }, ctx);
    await projectService.archive(project.id, ctx);
    try {
      await raidService.create({ type: "RISK", title: "不该创建", projectId: project.id }, ctx);
      throw new Error("应当抛错");
    } catch (error) {
      expect((error as AppError).status).toBe(409);
    }
  });
});

describe("raidService — 关闭", () => {
  it("closureNote 为空被 schema 拒绝", async () => {
    const { closeRaidSchema } = await import("@/modules/work/schemas/raid");
    expect(closeRaidSchema.safeParse({ closureNote: "   " }).success).toBe(false);
  });

  it("close 写 closedAt + closureNote + status，并写两条审计", async () => {
    recorded = [];
    const created = await raidService.create({ type: "ISSUE", title: "待关闭问题" }, ctx);
    const closed = await raidService.close(created.id, { closureNote: "已修复并验证" }, ctx);
    expect(closed.status).toBe("CLOSED");
    expect(closed.closedAt).toBe(FIXED_NOW.toISOString());
    expect(closed.closureNote).toBe("已修复并验证");

    const actions = recorded.map((event) => event.action);
    expect(actions).toContain("RAID_STATUS_CHANGED");
    expect(actions).toContain("RAID_CLOSED");
    const closeEvent = recorded.find((event) => event.action === "RAID_CLOSED");
    expect(closeEvent?.afterJson).toContain("已修复并验证");
    const stored = await db.prisma.auditEvent.findMany({
      where: { entityId: created.id, action: "RAID_CLOSED" },
    });
    expect(stored).toHaveLength(1);
  });
});
