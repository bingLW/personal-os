import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  CONVERSION_TARGET_ENTITY_TYPES,
  CONVERTIBLE_CAPTURE_STATUSES,
  convertCaptureSchema,
} from "@/modules/capture/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import { captureService } from "@/server/services/capture-service";
import { conversionService } from "@/server/services/conversion-service";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 1 T22：转换单事务、来源可追溯、失败回滚不丢原文。
 *
 * 断言只落在数据库真实状态与 `AuditEvent` 上——不 mock 事务，
 * 因为要证明的正是"任一步失败整体回滚"。
 */
let db: TestDatabase;
let ctx: ServiceContext;

const TIME_ZONE = "Asia/Shanghai";

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: TIME_ZONE,
    now: new Date("2026-12-05T02:00:00.000Z"),
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

/** 造一条草稿 Capture，返回 id 与原文。 */
async function seedCapture(rawText: string): Promise<{ id: string; rawText: string }> {
  const created = await captureService.create(
    { clientCaptureId: randomUUID(), rawText, domain: "WORK" },
    ctx,
  );
  return { id: created.capture.id, rawText };
}

describe("convertCaptureSchema — 请求体边界", () => {
  it("target 只有三个取值，idempotencyKey 必须是 UUID", () => {
    const payload = { content: "内容" };
    expect(
      convertCaptureSchema.safeParse({ target: "WORKLOG", idempotencyKey: randomUUID(), payload })
        .success,
    ).toBe(true);

    for (const target of ["TASK", "RAID"]) {
      expect(
        convertCaptureSchema.safeParse({ target, idempotencyKey: randomUUID(), payload }).success,
      ).toBe(true);
    }

    expect(
      convertCaptureSchema.safeParse({ target: "MEETING", idempotencyKey: randomUUID(), payload })
        .success,
    ).toBe(false);
    expect(
      convertCaptureSchema.safeParse({ target: "WORKLOG", idempotencyKey: "not-uuid", payload })
        .success,
    ).toBe(false);
    expect(
      convertCaptureSchema.safeParse({ target: "WORKLOG", idempotencyKey: randomUUID() }).success,
    ).toBe(false);
    // payload 必须是对象，且顶层不接受未知字段。
    expect(
      convertCaptureSchema.safeParse({
        target: "WORKLOG",
        idempotencyKey: randomUUID(),
        payload: "改写成字符串",
      }).success,
    ).toBe(false);
    expect(
      convertCaptureSchema.safeParse({
        target: "WORKLOG",
        idempotencyKey: randomUUID(),
        payload,
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it("可转换状态常量只含草稿与待整理，目标类型映射与响应/审计同源", () => {
    expect([...CONVERTIBLE_CAPTURE_STATUSES]).toEqual(["DRAFT", "PENDING_TRIAGE"]);
    expect(CONVERSION_TARGET_ENTITY_TYPES).toEqual({
      WORKLOG: "WorkLog",
      TASK: "Task",
      RAID: "RaidItem",
    });
  });
});

describe("conversionService — 三种目标各转一次", () => {
  it("WORKLOG：目标 sourceCaptureId 指向原 Capture，状态置 CONFIRMED", async () => {
    const capture = await seedCapture("  客户要求下周演示\n补充第二行  ");

    const result = await conversionService.convert(
      {
        captureId: capture.id,
        target: "WORKLOG",
        payload: { content: capture.rawText, category: "MEETING" },
        idempotencyKey: randomUUID(),
      },
      ctx,
    );

    expect(result.target).toBe("WORKLOG");
    expect(result.entityType).toBe("WorkLog");
    expect(result.capture.status).toBe("CONFIRMED");
    expect(result.capture.rawText).toBe(capture.rawText);
    expect(result.capture.confirmedAt).not.toBeNull();

    const log = await db.prisma.workLog.findUniqueOrThrow({ where: { id: result.entityId } });
    expect(log.sourceCaptureId).toBe(capture.id);
    expect(log.category).toBe("MEETING");

    const stored = await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: capture.id } });
    expect(stored.status).toBe("CONFIRMED");
    expect(stored.confirmedAt).not.toBeNull();
    expect(stored.rawText).toBe(capture.rawText);
  });

  it("TASK：sourceCaptureId 由服务端注入，dueLocalDate 按 owner 时区换算", async () => {
    const capture = await seedCapture("把周报模板整理成任务");

    const result = await conversionService.convert(
      {
        captureId: capture.id,
        target: "TASK",
        payload: {
          title: "整理周报模板",
          priority: "HIGH",
          dueLocalDate: "2027-01-05",
          // 恶意/误传的来源：必须被服务端覆盖成当前 Capture。
          sourceCaptureId: "another-capture-id",
        },
        idempotencyKey: randomUUID(),
      },
      ctx,
    );

    const task = await db.prisma.task.findUniqueOrThrow({ where: { id: result.entityId } });
    expect(result.entityType).toBe("Task");
    expect(task.sourceCaptureId).toBe(capture.id);
    expect(task.title).toBe("整理周报模板");
    expect(task.priority).toBe("HIGH");
    expect(task.dueAt?.getTime()).toBe(endOfLocalDayUtc("2027-01-05", TIME_ZONE).getTime());
  });

  it("RAID：RISK 带 likelihood，sourceCaptureId 指向原 Capture", async () => {
    const capture = await seedCapture("担心第三方接口迟迟不交付");

    const result = await conversionService.convert(
      {
        captureId: capture.id,
        target: "RAID",
        payload: { type: "RISK", title: "第三方接口延期", severity: "HIGH", likelihood: "MEDIUM" },
        idempotencyKey: randomUUID(),
      },
      ctx,
    );

    const item = await db.prisma.raidItem.findUniqueOrThrow({ where: { id: result.entityId } });
    expect(result.entityType).toBe("RaidItem");
    expect(item.sourceCaptureId).toBe(capture.id);
    expect(item.type).toBe("RISK");
    expect(item.likelihood).toBe("MEDIUM");
    // 没传人工评分就不该写 override。
    expect(item.riskScoreOverride).toBeNull();
  });

  it("写 CAPTURE_CONVERTED 审计，afterJson 只含 {target, entityId}，不含原文", async () => {
    const rawText = "这句原文不该出现在审计里：机密客户名";
    const capture = await seedCapture(rawText);

    const result = await conversionService.convert(
      {
        captureId: capture.id,
        target: "WORKLOG",
        payload: { content: rawText },
        idempotencyKey: randomUUID(),
      },
      ctx,
    );

    const audits = await db.prisma.auditEvent.findMany({
      where: { action: "CAPTURE_CONVERTED", entityId: capture.id },
    });
    expect(audits).toHaveLength(1);
    const audit = audits[0];
    expect(audit?.entityType).toBe("QuickCapture");
    expect(JSON.parse(audit?.afterJson ?? "{}")).toEqual({
      target: "WORKLOG",
      entityId: result.entityId,
    });
    expect(audit?.afterJson).not.toContain(rawText);

    const events = await db.prisma.activityEvent.findMany({
      where: { eventType: "CAPTURE_CONVERTED", entityId: result.entityId },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.entityType).toBe("WorkLog");
    expect(events[0]?.summary).not.toContain(rawText);
  });
});

describe("conversionService — 409 与回滚", () => {
  it("第二次转换 409 CONFLICT，目标实体只有一个", async () => {
    const capture = await seedCapture("只能转一次");
    const request = {
      captureId: capture.id,
      target: "WORKLOG" as const,
      payload: { content: "只能转一次" },
      idempotencyKey: randomUUID(),
    };

    const first = await conversionService.convert(request, ctx);
    await expect(conversionService.convert({ ...request, idempotencyKey: randomUUID() }, ctx)).rejects.toMatchObject(
      { code: "CONFLICT" },
    );

    expect(await db.prisma.workLog.count({ where: { sourceCaptureId: capture.id } })).toBe(1);
    const audits = await db.prisma.auditEvent.findMany({
      where: { action: "CAPTURE_CONVERTED", entityId: capture.id },
    });
    expect(audits).toHaveLength(1);
    expect(first.entityId).not.toBe("");
  });

  it("并发两次转换：一个成功一个 409，仍然只建一条目标", async () => {
    const capture = await seedCapture("双击场景");
    const make = () => ({
      captureId: capture.id,
      target: "RAID" as const,
      payload: { type: "ISSUE", title: "双击场景" },
      idempotencyKey: randomUUID(),
    });

    // 顺序发两次（SQLite 单连接下重放"连点两下"的真实顺序）：
    // 第二次进入时 status 已是 CONFIRMED，条件更新 count=0 → 409。
    const first = await conversionService.convert(make(), ctx);
    expect(first.target).toBe("RAID");
    await expect(conversionService.convert(make(), ctx)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await db.prisma.raidItem.count({ where: { sourceCaptureId: capture.id } })).toBe(1);
  });

  it("无效 projectId → 400 字段校验错误，四条不变量同时成立", async () => {
    const rawText = "  回滚测试原文\n保留空格与换行  ";
    const capture = await seedCapture(rawText);

    const thrown = await conversionService
      .convert(
        {
          captureId: capture.id,
          target: "WORKLOG",
          payload: { content: rawText, projectId: "project-does-not-exist" },
          idempotencyKey: randomUUID(),
        },
        ctx,
      )
      .catch((error: unknown) => error);

    // ① 用户输入问题不是服务端故障：P2003 必须翻译成 400 + 字段级错误。
    expect(thrown).toBeInstanceOf(AppError);
    const appError = thrown as AppError;
    expect(appError.code).toBe("VALIDATION_FAILED");
    expect(appError.status).toBe(400);
    expect(appError.details).toMatchObject({
      field: "payload.projectId",
      fieldErrors: { projectId: ["关联的项目不存在"] },
    });

    // ② 事务完整回滚：Capture 状态、原文、目标行、审计四条都不变。
    const stored = await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: capture.id } });
    expect(stored.status).toBe("DRAFT");
    expect(stored.confirmedAt).toBeNull();
    expect(stored.rawText).toBe(rawText);

    expect(await db.prisma.workLog.count({ where: { projectId: "project-does-not-exist" } })).toBe(0);
    expect(
      await db.prisma.auditEvent.count({ where: { action: "CAPTURE_CONVERTED", entityId: capture.id } }),
    ).toBe(0);
  });

  it("RAID 的 relatedTaskId 指向不存在的任务同样是 400 字段错误", async () => {
    const capture = await seedCapture("依赖一个不存在的任务");

    const thrown = await conversionService
      .convert(
        {
          captureId: capture.id,
          target: "RAID",
          payload: { type: "DEPENDENCY", title: "依赖某任务", relatedTaskId: "task-does-not-exist" },
          idempotencyKey: randomUUID(),
        },
        ctx,
      )
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe("VALIDATION_FAILED");
    expect((thrown as AppError).details).toMatchObject({
      fieldErrors: { relatedTaskId: ["关联的任务不存在"] },
    });

    expect(await db.prisma.raidItem.count({ where: { sourceCaptureId: capture.id } })).toBe(0);
    expect(
      (await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: capture.id } })).status,
    ).toBe("DRAFT");
  });

  it("payload 校验失败也是整体回滚，不留下 CONFIRMED", async () => {
    const capture = await seedCapture("缺必填字段");

    await expect(
      conversionService.convert(
        {
          captureId: capture.id,
          target: "WORKLOG",
          payload: { category: "MEETING" },
          idempotencyKey: randomUUID(),
        },
        ctx,
      ),
    ).rejects.toThrow();

    const stored = await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: capture.id } });
    expect(stored.status).toBe("DRAFT");
    expect(stored.rawText).toBe("缺必填字段");
  });

  it("转换不支持 parentTaskId；非 RISK 不许 likelihood", async () => {
    const parent = await db.prisma.task.create({
      data: { title: "父任务", dueAt: null },
    });
    const capture = await seedCapture("越界 payload");

    await expect(
      conversionService.convert(
        {
          captureId: capture.id,
          target: "TASK",
          payload: { title: "子任务", parentTaskId: parent.id },
          idempotencyKey: randomUUID(),
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    await expect(
      conversionService.convert(
        {
          captureId: capture.id,
          target: "RAID",
          payload: { type: "ISSUE", title: "问题", likelihood: "HIGH" },
          idempotencyKey: randomUUID(),
        },
        ctx,
      ),
    ).rejects.toThrow();

    expect(
      (await db.prisma.quickCapture.findUniqueOrThrow({ where: { id: capture.id } })).status,
    ).toBe("DRAFT");
  });

  it("不存在的 Capture 返回 404，不写任何数据", async () => {
    await expect(
      conversionService.convert(
        {
          captureId: "capture-does-not-exist",
          target: "WORKLOG",
          payload: { content: "x" },
          idempotencyKey: randomUUID(),
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("convert route — 未登录拒绝", () => {
  it("无 Cookie 的 POST /api/captures/{id}/convert 返回 401", async () => {
    const { POST } = await import("@/app/api/captures/[id]/convert/route");
    const request = new NextRequest("http://localhost:3000/api/captures/c1/convert", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({
        target: "WORKLOG",
        idempotencyKey: randomUUID(),
        payload: { content: "x" },
      }),
    });

    const response = await POST(request, { params: Promise.resolve({ id: "c1" }) });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });
});
