import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { listTimelineQuerySchema } from "@/modules/timeline/schemas";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { timelineService } from "@/server/services/timeline-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * Phase 2 T29：时间线聚合服务与 API（phase2-design.md §3.3 / §7 T29）。
 *
 * 固定时钟：`2026-12-03T02:00:00Z` = 上海 `2026-12-03 10:00`，所以 owner 的"今天"是 `2026-12-03`。
 * 上海时区下每一天是 UTC 的 `[前一日 16:00, 当日 16:00)`，
 * 因此 `2026-12-02T16:00:00Z` 属于当地 `12-03`，`2026-12-03T15:59:59.999Z` 也属于当地 `12-03`
 * —— 这正是"不按 UTC 切日"的判据。
 */
let db: TestDatabase;
let ctx: ServiceContext;

const TZ = "Asia/Shanghai";

beforeAll(async () => {
  db = await createTestDatabase();
  ctx = createServiceContext({
    prisma: db.prisma,
    timeZone: TZ,
    now: new Date("2026-12-03T02:00:00.000Z"),
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

function query(overrides: Record<string, unknown> = {}) {
  return listTimelineQuerySchema.parse(overrides);
}

async function list(overrides: Record<string, unknown> = {}) {
  return timelineService.list(query(overrides), ctx);
}

function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(AppError);
  const details = (error as AppError).details as
    | { fieldErrors?: Record<string, string[]> }
    | undefined;
  return details?.fieldErrors ?? {};
}

/** 造一条任务：`dueAt` 可为空（走 `createdAt` 兜底）。 */
async function seedTask(
  title: string,
  times: { dueAt?: Date | null; createdAt?: Date; status?: string } = {},
) {
  return db.prisma.task.create({
    data: {
      title,
      status: times.status ?? "TODO",
      dueAt: times.dueAt ?? null,
      ...(times.createdAt === undefined ? {} : { createdAt: times.createdAt }),
    },
  });
}

async function seedCapture(rawText: string, occurredAt: Date, domain = "WORK") {
  return db.prisma.quickCapture.create({
    data: { clientCaptureId: randomUUID(), rawText, domain, occurredAt },
  });
}

describe("timelineService — 六类聚合与分组", () => {
  it("同一天的六类源数据混在一起，按 localDate 分组、组内按生效时间倒序", async () => {
    const project = await db.prisma.project.create({ data: { name: "时间线项目" } });
    const goal = await db.prisma.learningGoal.create({
      data: { title: "时间线目标", subject: "数据库" },
    });

    const task = await seedTask("写时间线聚合", {
      dueAt: new Date("2026-12-03T02:00:00.000Z"),
      status: "IN_PROGRESS",
    });
    const milestone = await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "时间线里程碑",
        plannedAt: new Date("2026-12-03T03:00:00.000Z"),
      },
    });
    const workLog = await db.prisma.workLog.create({
      data: {
        projectId: project.id,
        content: "时间线工作日志",
        occurredAt: new Date("2026-12-03T04:00:00.000Z"),
      },
    });
    const workout = await db.prisma.workoutSession.create({
      data: {
        workoutType: "STRENGTH",
        occurredAt: new Date("2026-12-03T05:00:00.000Z"),
        durationMinutes: 45,
        sets: {
          create: [
            { exerciseNameSnapshot: "深蹲", setOrder: 1, weight: 60, reps: 5 },
            { exerciseNameSnapshot: "卧推", setOrder: 2, weight: 40, reps: 8 },
          ],
        },
      },
    });
    const study = await db.prisma.studySession.create({
      data: {
        goalId: goal.id,
        content: "时间线学习记录",
        durationMinutes: 30,
        occurredAt: new Date("2026-12-03T06:00:00.000Z"),
      },
    });
    const capture = await seedCapture("时间线快速记录", new Date("2026-12-03T07:00:00.000Z"));

    const result = await list({ fromLocalDate: "2026-12-03", toLocalDate: "2026-12-03" });

    expect(result.days).toHaveLength(1);
    const day = result.days[0];
    expect(day?.localDate).toBe("2026-12-03");

    const items = day?.items ?? [];
    expect(items.map((item) => item.id)).toEqual([
      capture.id,
      study.id,
      workout.id,
      workLog.id,
      milestone.id,
      task.id,
    ]);
    expect(items.map((item) => item.type)).toEqual([
      "CAPTURE",
      "STUDY",
      "WORKOUT",
      "WORK_LOG",
      "MILESTONE",
      "TASK",
    ]);

    const byType = new Map(items.map((item) => [item.type, item]));
    expect(byType.get("TASK")).toMatchObject({
      title: "写时间线聚合",
      subtitle: "进行中",
      occurredAt: "2026-12-03T02:00:00.000Z",
      localDate: "2026-12-03",
    });
    expect(byType.get("MILESTONE")).toMatchObject({
      title: "时间线里程碑",
      subtitle: "时间线项目",
    });
    expect(byType.get("WORK_LOG")).toMatchObject({
      title: "时间线工作日志",
      subtitle: "时间线项目",
    });
    expect(byType.get("WORKOUT")).toMatchObject({ title: "力量", subtitle: "45 分钟 · 2 组" });
    expect(byType.get("STUDY")).toMatchObject({
      title: "时间线学习记录",
      subtitle: "时间线目标 · 30 分钟",
    });
    expect(byType.get("CAPTURE")).toMatchObject({ title: "时间线快速记录", subtitle: "工作" });
  });

  it("时区边界：当地 00:00:00 与 23:59:59.999 都算当天，且不按 UTC 切日", async () => {
    // 上海 12-03 00:00:00 = UTC 12-02T16:00:00Z；UTC 日界会把它算进 12-02
    const firstMoment = await seedCapture("当地零点", new Date("2026-12-02T16:00:00.000Z"));
    const lastMoment = await seedCapture(
      "当地末刻",
      new Date("2026-12-03T15:59:59.999Z"),
    );

    const day3 = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
    });
    const ids3 = (day3.days[0]?.items ?? []).map((item) => item.id);
    expect(ids3).toContain(firstMoment.id);
    expect(ids3).toContain(lastMoment.id);
    expect(day3.days[0]?.localDate).toBe("2026-12-03");

    const day2 = await list({
      fromLocalDate: "2026-12-02",
      toLocalDate: "2026-12-02",
      types: "CAPTURE",
    });
    const ids2 = (day2.days[0]?.items ?? []).map((item) => item.id);
    expect(ids2).not.toContain(firstMoment.id);
    expect(ids2).not.toContain(lastMoment.id);
  });
});

describe("timelineService — TASK 的生效时间 = dueAt ?? createdAt", () => {
  it("dueAt 为空时回落 createdAt，并按创建时间落在那一天", async () => {
    const createdAt = new Date("2026-12-03T01:00:00.000Z"); // 当地 09:00
    const task = await seedTask("没有截止时间的任务", { dueAt: null, createdAt });

    const result = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "TASK",
    });
    const found = (result.days[0]?.items ?? []).find((item) => item.id === task.id);
    expect(found).toBeDefined();
    expect(found?.occurredAt).toBe(createdAt.toISOString());
    expect(found?.localDate).toBe("2026-12-03");
  });

  it("有 dueAt 时用 dueAt：即使 createdAt 在区间外也要出现，并落在 dueAt 那天", async () => {
    const dueAt = new Date("2026-12-01T03:00:00.000Z");
    const task = await seedTask("有截止时间的任务", {
      dueAt,
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
    });

    const result = await list({
      fromLocalDate: "2026-12-01",
      toLocalDate: "2026-12-01",
      types: "TASK",
    });
    const found = (result.days[0]?.items ?? []).find((item) => item.id === task.id);
    expect(found?.occurredAt).toBe(dueAt.toISOString());
    expect(found?.localDate).toBe("2026-12-01");
  });

  it("dueAt 为空且 createdAt 在区间外的任务不出现", async () => {
    const task = await seedTask("很久以前建的空截止任务", {
      dueAt: null,
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    const result = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "TASK",
    });
    const ids = (result.days[0]?.items ?? []).map((item) => item.id);
    expect(ids).not.toContain(task.id);
  });

  it("plannedAt 为空的里程碑被跳过", async () => {
    const project = await db.prisma.project.create({ data: { name: "空计划项目" } });
    const skipped = await db.prisma.milestone.create({
      data: { projectId: project.id, name: "没有计划日的里程碑" },
    });
    const kept = await db.prisma.milestone.create({
      data: {
        projectId: project.id,
        name: "有计划日的里程碑",
        plannedAt: new Date("2026-12-03T09:00:00.000Z"),
      },
    });

    const result = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "MILESTONE",
    });
    const ids = (result.days[0]?.items ?? []).map((item) => item.id);
    expect(ids).toContain(kept.id);
    expect(ids).not.toContain(skipped.id);
  });
});

describe("timelineService — types 过滤与空区间", () => {
  it("types 只返回指定类型；不传则六类都查", async () => {
    const onlyTasks = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "TASK,CAPTURE",
    });
    const types = new Set(
      onlyTasks.days.flatMap((day) => day.items.map((item) => item.type)),
    );
    expect([...types].every((type) => type === "TASK" || type === "CAPTURE")).toBe(true);
    expect(types.size).toBeGreaterThan(1);

    const all = await list({ fromLocalDate: "2026-12-03", toLocalDate: "2026-12-03" });
    const allTypes = new Set(all.days.flatMap((day) => day.items.map((item) => item.type)));
    expect(allTypes.has("WORKOUT")).toBe(true);
    expect(allTypes.has("STUDY")).toBe(true);
  });

  it("空区间返回 days: []，不补空天", async () => {
    const result = await list({ fromLocalDate: "2025-01-05", toLocalDate: "2025-01-07" });
    expect(result.days).toEqual([]);
    expect(result.meta.totalDays).toBe(3);
    expect(result.meta.truncatedTypes).toEqual([]);
    expect(result.meta.truncatedWindowCounts).toEqual({});
  });
});

describe("timelineService — 以天为单位的分页", () => {
  it("page 是天页：窗口从 toLocalDate 往回数，越界页返回空", async () => {
    await seedCapture("分页-1130", new Date("2026-11-30T03:00:00.000Z"));
    await seedCapture("分页-1201", new Date("2026-12-01T03:00:00.000Z"));
    await seedCapture("分页-1202", new Date("2026-12-02T03:00:00.000Z"));

    const page1 = await list({
      fromLocalDate: "2026-11-30",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
      pageSize: 2,
      page: 1,
    });
    expect(page1.meta).toMatchObject({
      page: 1,
      pageSize: 2,
      totalDays: 4,
      totalPages: 2,
      fromLocalDate: "2026-11-30",
      toLocalDate: "2026-12-03",
      windowFromLocalDate: "2026-12-02",
      windowToLocalDate: "2026-12-03",
    });
    expect(page1.days.map((day) => day.localDate)).toEqual(["2026-12-03", "2026-12-02"]);

    const page2 = await list({
      fromLocalDate: "2026-11-30",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
      pageSize: 2,
      page: 2,
    });
    expect(page2.meta.windowFromLocalDate).toBe("2026-11-30");
    expect(page2.meta.windowToLocalDate).toBe("2026-12-01");
    expect(page2.days.map((day) => day.localDate)).toEqual(["2026-12-01", "2026-11-30"]);

    const page3 = await list({
      fromLocalDate: "2026-11-30",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
      pageSize: 2,
      page: 3,
    });
    expect(page3.days).toEqual([]);
    // 越界页没有窗口：必须是 null，不能是"起点被钳到 from、终点还在区间外"的倒挂区间
    expect(page3.meta.windowFromLocalDate).toBeNull();
    expect(page3.meta.windowToLocalDate).toBeNull();

    // 远越界页（page=99，与 QA 报的形态一致）同样只能是 null
    const farPage = await list({
      fromLocalDate: "2026-11-30",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
      pageSize: 2,
      page: 99,
    });
    expect(farPage.days).toEqual([]);
    expect(farPage.meta.totalPages).toBe(2);
    expect(farPage.meta.windowFromLocalDate).toBeNull();
    expect(farPage.meta.windowToLocalDate).toBeNull();
  });

  it("不变量：正常页（首 / 中 / 末）的 window 不倒挂，且都落在请求区间内", async () => {
    const fromLocalDate = "2026-10-01";
    const toLocalDate = "2026-10-31";
    const pageSize = 14;
    // 31 天 / 每页 14 天 → 3 页；末页只有 3 天，是最容易被"钳起点"逻辑写坏的一页
    const expectedTotalPages = 3;

    for (const page of [1, 2, expectedTotalPages]) {
      const result = await list({
        fromLocalDate,
        toLocalDate,
        types: "TASK",
        pageSize,
        page,
      });
      const { windowFromLocalDate, windowToLocalDate } = result.meta;

      expect(result.meta.totalPages).toBe(expectedTotalPages);
      expect(windowFromLocalDate).not.toBeNull();
      expect(windowToLocalDate).not.toBeNull();
      // 收窄类型：上面两行只是断言，这里让 TS 也知道不是 null
      if (windowFromLocalDate === null || windowToLocalDate === null) {
        throw new Error(`第 ${page} 页是正常页，window 不应为 null`);
      }

      // 不变量 1：区间不倒挂
      expect(windowFromLocalDate <= windowToLocalDate).toBe(true);
      // 不变量 2：窗口两端都落在请求区间内
      expect(windowFromLocalDate >= fromLocalDate).toBe(true);
      expect(windowToLocalDate <= toLocalDate).toBe(true);
      // 不变量 3：两端各自贴边——第 1 页的终点顶在 toLocalDate，
      // 末页的起点被钳到 fromLocalDate（只有这一页会被钳，钳的也只该是起点）
      if (page === 1) {
        expect(windowToLocalDate).toBe(toLocalDate);
        expect(windowFromLocalDate).toBe("2026-10-18");
      }
      if (page === expectedTotalPages) {
        expect(windowFromLocalDate).toBe(fromLocalDate);
        expect(windowToLocalDate).toBe("2026-10-03");
      }
    }
  });

  it("缺省区间：to = owner 今天，from = to - (pageSize - 1)", async () => {
    const result = await list({ types: "TASK" });
    expect(result.meta.toLocalDate).toBe("2026-12-03");
    expect(result.meta.fromLocalDate).toBe("2026-11-20"); // 14 天
    expect(result.meta.pageSize).toBe(14);
    expect(result.meta.totalDays).toBe(14);
    expect(result.meta.totalPages).toBe(1);
  });
});

describe("timelineService — 参数校验", () => {
  it("pageSize 上限 31：32 → 400，31 通过", async () => {
    expect(listTimelineQuerySchema.safeParse({ pageSize: "32" }).success).toBe(false);
    expect(listTimelineQuerySchema.safeParse({ pageSize: "0" }).success).toBe(false);
    expect(listTimelineQuerySchema.parse({ pageSize: "31" }).pageSize).toBe(31);
    expect(listTimelineQuerySchema.parse({}).pageSize).toBe(14);
  });

  it("types 非法值 / 空值 → 400；合法值去空白去重", async () => {
    expect(listTimelineQuerySchema.safeParse({ types: "FOO" }).success).toBe(false);
    expect(listTimelineQuerySchema.safeParse({ types: "" }).success).toBe(false);
    expect(listTimelineQuerySchema.safeParse({ types: "TASK,task" }).success).toBe(false);
    expect(listTimelineQuerySchema.parse({ types: " TASK , WORKOUT ,TASK" }).types).toEqual([
      "TASK",
      "WORKOUT",
    ]);
  });

  it("from > to → 400 字段错误；区间超过 92 天 → 400 字段错误", async () => {
    expect(
      listTimelineQuerySchema.safeParse({
        fromLocalDate: "2026-12-03",
        toLocalDate: "2026-12-01",
      }).success,
    ).toBe(false);

    // 只给 from，to 取默认今天 → 跨度 93 天
    const tooWide = await list({ fromLocalDate: "2026-09-02", types: "TASK" }).catch(
      (error: unknown) => error,
    );
    expect(fieldErrorsOf(tooWide).fromLocalDate?.[0]).toContain("92");

    const ninetyTwo = await list({ fromLocalDate: "2026-09-03", types: "TASK" });
    expect(ninetyTwo.meta.totalDays).toBe(92);
  });
});

describe("timelineService — 单类截断", () => {
  it("同一类超过 200 条时截到 200 条，并在 meta.truncatedTypes 里标记", async () => {
    const occurredAt = new Date("2026-11-25T02:00:00.000Z");
    await db.prisma.task.createMany({
      data: Array.from({ length: 201 }, (_, index) => ({
        title: `批量任务-${index}`,
        status: "TODO",
        dueAt: occurredAt,
      })),
    });

    const result = await list({
      fromLocalDate: "2026-11-25",
      toLocalDate: "2026-11-25",
      types: "TASK",
    });
    expect(result.meta.truncatedTypes).toEqual(["TASK"]);
    expect(result.days[0]?.items).toHaveLength(200);
    // 精确总数必须是 201，而不是「> 200」这种模糊值
    expect(result.meta.truncatedWindowCounts).toEqual({ TASK: 201 });
  });

  it("计数与 findMany 同口径：有截止 + 无截止（createdAt 兜底）两路都要计进总数", async () => {
    const occurredAt = new Date("2026-11-23T02:00:00.000Z");
    await db.prisma.task.createMany({
      data: Array.from({ length: 201 }, (_, index) => ({
        title: `计数任务-${index}`,
        status: "TODO",
        dueAt: occurredAt,
      })),
    });
    // 同一天再放 2 条「没有截止时间、靠 createdAt 兜底」的任务：
    // 只按 dueAt 计数的实现会把它们漏掉，总数就会变成 201 而不是 203
    await seedTask("无截止-1", { dueAt: null, createdAt: occurredAt });
    await seedTask("无截止-2", { dueAt: null, createdAt: occurredAt });

    const result = await list({
      fromLocalDate: "2026-11-23",
      toLocalDate: "2026-11-23",
      types: "TASK,MILESTONE",
    });

    expect(result.meta.truncatedTypes).toEqual(["TASK"]);
    expect(result.meta.truncatedWindowCounts).toEqual({ TASK: 203 });
    expect(result.days[0]?.items).toHaveLength(200);
  });

  it("未超过上限的类型不进 truncatedTypes，也不进 truncatedWindowCounts（不填 0）", async () => {
    const result = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "MILESTONE",
    });
    expect(result.meta.truncatedTypes).toEqual([]);
    expect(result.meta.truncatedWindowCounts).toEqual({});
    expect(result.meta.truncatedWindowCounts.MILESTONE).toBeUndefined();
  });

  it("truncatedWindowCounts 只数当前页窗口，不是整个请求区间", async () => {
    // 31 天区间、pageSize=14 → 第 1 页只覆盖最近 14 天（10-18..10-31）
    await db.prisma.quickCapture.createMany({
      data: Array.from({ length: 205 }, (_, index) => ({
        clientCaptureId: randomUUID(),
        rawText: `窗口内记录-${index}`,
        occurredAt: new Date("2026-10-20T02:00:00.000Z"),
      })),
    });
    // 窗口外的 3 条：属于请求区间（10-01..10-31），但不属于第 1 页的窗口
    await db.prisma.quickCapture.createMany({
      data: Array.from({ length: 3 }, (_, index) => ({
        clientCaptureId: randomUUID(),
        rawText: `窗口外记录-${index}`,
        occurredAt: new Date("2026-10-01T02:00:00.000Z"),
      })),
    });

    const page1 = await list({
      fromLocalDate: "2026-10-01",
      toLocalDate: "2026-10-31",
      types: "CAPTURE",
      pageSize: 14,
      page: 1,
    });
    expect(page1.meta.totalDays).toBe(31);
    expect(page1.meta.totalPages).toBe(3);
    expect(page1.meta.windowFromLocalDate).toBe("2026-10-18");
    expect(page1.meta.windowToLocalDate).toBe("2026-10-31");
    expect(page1.meta.truncatedTypes).toEqual(["CAPTURE"]);
    // 205 而不是 208：口径是"当前页窗口内"，不是 fromLocalDate..toLocalDate
    expect(page1.meta.truncatedWindowCounts).toEqual({ CAPTURE: 205 });
    expect(page1.days[0]?.items).toHaveLength(200);

    // 第 3 页窗口 10-01..10-03（31 - 2×14 = 3）：只有 3 条，未截断 → 计数对象为空
    const page3 = await list({
      fromLocalDate: "2026-10-01",
      toLocalDate: "2026-10-31",
      types: "CAPTURE",
      pageSize: 14,
      page: 3,
    });
    expect(page3.meta.windowFromLocalDate).toBe("2026-10-01");
    expect(page3.meta.windowToLocalDate).toBe("2026-10-03");
    expect(page3.meta.truncatedTypes).toEqual([]);
    expect(page3.meta.truncatedWindowCounts).toEqual({});
    expect(page3.days[0]?.items).toHaveLength(3);
  });
});

describe("timeline DTO — 摘要规整", () => {
  it("长文本截断到 60 字加省略号，多行压成单行", async () => {
    const longText = "学".repeat(80);
    const longCapture = await seedCapture(longText, new Date("2026-12-03T10:00:00.000Z"));
    const multiline = await seedCapture(
      "第一行\n\n第二行   多余空格",
      new Date("2026-12-03T11:00:00.000Z"),
    );

    const result = await list({
      fromLocalDate: "2026-12-03",
      toLocalDate: "2026-12-03",
      types: "CAPTURE",
    });
    const items = result.days[0]?.items ?? [];
    const longItem = items.find((item) => item.id === longCapture.id);
    const multiItem = items.find((item) => item.id === multiline.id);

    expect(longItem?.title).toBe(`${"学".repeat(60)}…`);
    expect(longItem?.title).toHaveLength(61);
    expect(multiItem?.title).toBe("第一行 第二行 多余空格");
  });
});

describe("timeline route — 未登录拒绝", () => {
  it("GET /api/timeline 未登录返回 401 + UNAUTHENTICATED", async () => {
    const route = await import("@/app/api/timeline/route");
    const request = new NextRequest("http://localhost:3000/api/timeline", { method: "GET" });
    const response = await route.GET(request, {});

    expect(response.status).toBe(401);
    const payload = (await response.json()) as { code?: string };
    expect(payload.code).toBe("UNAUTHENTICATED");
  });
});
