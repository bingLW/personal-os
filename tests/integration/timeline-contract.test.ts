import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  TIMELINE_MAX_PAGE_SIZE,
  TIMELINE_MAX_RANGE_DAYS,
  listTimelineQuerySchema,
} from "@/modules/timeline/schemas";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { timelineService, type TimelineMeta } from "@/server/services/timeline-service";
import { createTestDatabase, type TestDatabase } from "../helpers/test-db";

/**
 * 时间线**契约测试**——冻结"对外承诺了、但光看代码不容易知道"的行为。
 *
 * 与另两份的分工：
 * - `timeline-service.test.ts`（工程师）：主链路；
 * - `timeline-qa-verify.test.ts`（QA）：容易静默回归的口径（回落排序、DST、截断、查询次数）；
 * - **本文件**：T29 边界穷举后**拍板过**的对外行为。一条用例 = 一句承诺，`it()` 标题就是断言句。
 *
 * 两条写作纪律，破坏它们会让这份文件变成负债：
 * 1. **只冻结"决定过的"行为**。含糊处不要写断言——把未定义行为固化成契约，比没有测试更糟。
 * 2. **每条尽量带反向构造**。"有数据 → 1 项"必须配"无数据 → 0 项"，否则删掉实现的一半也照样绿。
 *
 * 数据隔离：`createTestDatabase()` 每次 `mkdtemp` + `migrate deploy`，**绝不碰**
 * `~/.personal-os-data/personal-os.db`。各用例用互不重叠的日期区间，共享一个临时库也不互相污染。
 */
let db: TestDatabase;

const SH = "Asia/Shanghai";

/** 显式传时区 / 时钟，避免用例依赖跑测试那台机器的日期。 */
function ctxIn(timeZone: string, prisma: PrismaClient = db.prisma): ServiceContext {
  return createServiceContext({
    prisma,
    timeZone,
    now: new Date("2026-12-03T02:00:00.000Z"),
  });
}

beforeAll(async () => {
  db = await createTestDatabase();
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

// ---------------------------------------------------------------------------
// 独立的时区工具（只依赖 Intl，刻意不复用 @/lib/dates）
// ---------------------------------------------------------------------------

function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const wall = Date.UTC(
    pick("year"),
    pick("month") - 1,
    pick("day"),
    pick("hour") % 24,
    pick("minute"),
    pick("second"),
  );
  return (wall - Math.floor(instant.getTime() / 1000) * 1000) / 60_000;
}

function localMidnightUtc(localDate: string, timeZone: string): Date {
  const [year, month, day] = localDate.split("-").map(Number);
  const naive = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  const first = naive - offsetMinutes(new Date(naive), timeZone) * 60_000;
  const second = naive - offsetMinutes(new Date(first), timeZone) * 60_000;
  return new Date(second);
}

function shiftDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function atLocalOffset(localDate: string, timeZone: string, offsetMs: number): Date {
  return new Date(localMidnightUtc(localDate, timeZone).getTime() + offsetMs);
}

/** 两个本地日期之间有多少个日历天（含首尾）。 */
function inclusiveDays(from: string, to: string): number {
  return (localMidnightUtc(to, "UTC").getTime() - localMidnightUtc(from, "UTC").getTime()) / 86_400_000 + 1;
}

// ---------------------------------------------------------------------------
// 调用与种子
// ---------------------------------------------------------------------------

type TimelineResult = { days: { localDate: string; items: { id: string; type: string; occurredAt: string }[] }[]; meta: TimelineMeta };

function list(overrides: Record<string, unknown>, ctx: ServiceContext = ctxIn(SH)): Promise<TimelineResult> {
  return timelineService.list(listTimelineQuerySchema.parse(overrides), ctx);
}

function seedCapture(rawText: string, occurredAt: Date) {
  return db.prisma.quickCapture.create({
    data: { clientCaptureId: randomUUID(), rawText, occurredAt, domain: "WORK" },
  });
}

// ---------------------------------------------------------------------------

describe("单天区间", () => {
  it("from 与 to 相同时只有一个日历天，有数据就返回恰好 1 个分组且条数对得上", async () => {
    const day = "2026-07-10";
    await seedCapture("单天-1", atLocalOffset(day, SH, 9 * 3_600_000));
    await seedCapture("单天-2", atLocalOffset(day, SH, 20 * 3_600_000));

    for (const pageSize of [1, 14, TIMELINE_MAX_PAGE_SIZE]) {
      const result = await list({ fromLocalDate: day, toLocalDate: day, pageSize, types: "CAPTURE" });
      expect(result.meta.totalDays).toBe(1);
      expect(result.meta.totalPages).toBe(1);
      expect(result.days).toHaveLength(1);
      expect(result.days[0]?.localDate).toBe(day);
      expect(result.days[0]?.items).toHaveLength(2);
    }
  });

  it("单天区间没有数据时返回空数组，而不是补一个空天", async () => {
    const day = "2026-07-11";
    const result = await list({ fromLocalDate: day, toLocalDate: day, types: "CAPTURE" });
    expect(result.meta.totalDays).toBe(1);
    expect(result.meta.totalPages).toBe(1);
    expect(result.days).toEqual([]);
  });
});

describe("区间与分页参数的上下限", () => {
  it(`区间上限是含 ${TIMELINE_MAX_RANGE_DAYS} 天，第 ${TIMELINE_MAX_RANGE_DAYS + 1} 天报 400 且错误挂在 fromLocalDate 上`, async () => {
    const to = "2026-09-30";
    const fromAtLimit = shiftDays(to, -(TIMELINE_MAX_RANGE_DAYS - 1));
    const fromOverLimit = shiftDays(to, -TIMELINE_MAX_RANGE_DAYS);

    const atLimit = await list({ fromLocalDate: fromAtLimit, toLocalDate: to, types: "CAPTURE" });
    expect(atLimit.meta.totalDays).toBe(TIMELINE_MAX_RANGE_DAYS);

    await expect(
      list({ fromLocalDate: fromOverLimit, toLocalDate: to, types: "CAPTURE" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      status: 400,
      message: `时间线区间最多 ${TIMELINE_MAX_RANGE_DAYS} 天`,
    });
  });

  it(`pageSize 与 page 都是闭区间：${TIMELINE_MAX_PAGE_SIZE} 与 1 通过，${TIMELINE_MAX_PAGE_SIZE + 1} 与 0 报 400`, async () => {
    const day = "2026-06-01";
    for (const pageSize of [1, TIMELINE_MAX_PAGE_SIZE]) {
      const result = await list({ fromLocalDate: day, toLocalDate: day, pageSize, types: "CAPTURE" });
      expect(result.meta.pageSize).toBe(pageSize);
    }

    const tooLarge = listTimelineQuerySchema.safeParse({ pageSize: TIMELINE_MAX_PAGE_SIZE + 1 });
    expect(tooLarge.success).toBe(false);
    expect(tooLarge.error?.issues[0]?.path).toEqual(["pageSize"]);

    const zeroSize = listTimelineQuerySchema.safeParse({ pageSize: 0 });
    expect(zeroSize.success).toBe(false);
    expect(zeroSize.error?.issues[0]?.path).toEqual(["pageSize"]);

    const zeroPage = listTimelineQuerySchema.safeParse({ page: 0 });
    expect(zeroPage.success).toBe(false);
    expect(zeroPage.error?.issues[0]?.path).toEqual(["page"]);
  });
});

describe("types 参数的解析", () => {
  it("types= 空串与 types=, 都按空集合报 400，不当作「全部六类」", async () => {
    for (const raw of ["", ",", " , "]) {
      const parsed = listTimelineQuerySchema.safeParse({ types: raw });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe("至少选择一种时间线类型");
    }
  });

  it("types 前后空白与空段被裁掉，不产生非法枚举值", () => {
    const parsed = listTimelineQuerySchema.safeParse({ types: " TASK , ,WORKOUT " });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.types).toEqual(["TASK", "WORKOUT"]);
  });

  it("types=TASK,TASK 去重成单类，重复值不会让同一类出现两次", async () => {
    const day = "2026-06-16";
    const task = await db.prisma.task.create({
      data: { title: "去重-任务", status: "TODO", dueAt: atLocalOffset(day, SH, 9 * 3_600_000) },
    });
    await seedCapture("去重-快速记录", atLocalOffset(day, SH, 10 * 3_600_000));

    const parsed = listTimelineQuerySchema.safeParse({ types: "TASK,TASK" });
    expect(parsed.data?.types).toEqual(["TASK"]);

    const result = await list({ fromLocalDate: day, toLocalDate: day, types: "TASK,TASK" });
    const items = result.days.flatMap((group) => group.items);
    expect(items.map((item) => item.id)).toEqual([task.id]);
    expect(items.every((item) => item.type === "TASK")).toBe(true);
  });

  it("types 大小写不符一律 400，不做猜测纠正", () => {
    const parsed = listTimelineQuerySchema.safeParse({ types: "task" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["types", 0]);
  });
});

describe("TASK 的两条装载路径", () => {
  it("同一任务同时有 dueAt 与 createdAt 时只出现一次、只计一次、occurredAt 取 dueAt", async () => {
    const day = "2026-04-14";
    const dueAt = atLocalOffset(day, SH, 9 * 3_600_000);
    const createdAt = atLocalOffset(day, SH, 8 * 3_600_000);

    const both = await db.prisma.task.create({
      data: { title: "两侧都在窗口内", status: "TODO", dueAt, createdAt },
    });
    const onlyDue = await db.prisma.task.create({
      data: {
        title: "只有 dueAt 在窗口内",
        status: "TODO",
        dueAt: atLocalOffset(day, SH, 10 * 3_600_000),
        createdAt: atLocalOffset(shiftDays(day, -30), SH, 8 * 3_600_000),
      },
    });
    const onlyCreated = await db.prisma.task.create({
      data: {
        title: "只有 createdAt 在窗口内",
        status: "TODO",
        dueAt: null,
        createdAt: atLocalOffset(day, SH, 11 * 3_600_000),
      },
    });
    const neither = await db.prisma.task.create({
      data: {
        title: "两侧都不在窗口内",
        status: "TODO",
        dueAt: atLocalOffset(shiftDays(day, -40), SH, 9 * 3_600_000),
        createdAt: atLocalOffset(shiftDays(day, -40), SH, 8 * 3_600_000),
      },
    });

    const result = await list({ fromLocalDate: day, toLocalDate: day, types: "TASK" });
    const items = result.days.flatMap((group) => group.items);
    const ids = items.map((item) => item.id);

    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3); // 没有任何一条被两条 where 各捞一次
    expect(ids).toContain(both.id);
    expect(ids).toContain(onlyDue.id);
    expect(ids).toContain(onlyCreated.id);
    expect(ids).not.toContain(neither.id);

    expect(items.find((item) => item.id === both.id)?.occurredAt).toBe(dueAt.toISOString());
  });

  it("截断路径下两条 where 的计数相加，不重复计入同一任务", async () => {
    const day = "2026-08-07";
    const bulk = Array.from({ length: 205 }, (_, index) => ({
      title: `双侧-${index}`,
      status: "TODO",
      dueAt: atLocalOffset(day, SH, 12 * 3_600_000 + index * 1_000),
      createdAt: atLocalOffset(day, SH, 6 * 3_600_000 + index * 1_000),
    }));
    await db.prisma.task.createMany({ data: bulk });

    const result = await list({ fromLocalDate: day, toLocalDate: day, types: "TASK", pageSize: 1 });

    // 205 条两侧都在窗口内：只该被计 205 次（不是 410 次）
    expect(result.meta.truncatedTypes).toEqual(["TASK"]);
    expect(result.meta.truncatedWindowCounts).toEqual({ TASK: 205 });
    expect(result.days.reduce((sum, group) => sum + group.items.length, 0)).toBe(200);
  });
});

describe("页数越界", () => {
  it("越界页返回空 days、空 truncatedTypes、空 truncatedWindowCounts，且不补空天", async () => {
    const to = "2026-05-20";
    const from = shiftDays(to, -2);
    for (const offset of [0, 1, 2]) {
      const date = shiftDays(to, -offset);
      await seedCapture(`越界-${date}`, atLocalOffset(date, SH, 10 * 3_600_000));
    }

    const inRange = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 1, types: "CAPTURE" });
    expect(inRange.meta.totalPages).toBe(3);
    expect(inRange.days).toHaveLength(1);

    const outOfRange = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 1, page: 4, types: "CAPTURE" });
    expect(outOfRange.meta.page).toBe(4);
    expect(outOfRange.meta.totalPages).toBe(3);
    expect(outOfRange.days).toEqual([]);
    expect(outOfRange.meta.truncatedTypes).toEqual([]);
    expect(outOfRange.meta.truncatedWindowCounts).toEqual({});
  });

  it("越界页的窗口字段是 null，不是夹取出来的区间", async () => {
    /**
     * 早期实现把 `windowStart` 夹回 `fromLocalDate`，于是越界页会输出
     * `windowFrom=2026-05-18`、`windowTo=2026-05-17` 这种**倒挂**区间（且 `page` 极大时
     * `windowTo` 会是 `"0NaN-NaN-NaN"` 这类溢出字符串）。已拍板改成 `null`：
     * 越界页没有窗口，消费方据此整段省掉区间文案，而不是读成两个端点。
     *
     * 这里**不依赖**上一条用例造的数据，也不依赖执行顺序：只断言 `meta`，
     * 而且用自己的日期区间（窗口字符串与谁有数据无关）。
     */
    const to = "2026-05-27";
    const from = shiftDays(to, -2);

    const outOfRange = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 1, page: 99 });
    expect(outOfRange.meta.windowFromLocalDate).toBeNull();
    expect(outOfRange.meta.windowToLocalDate).toBeNull();

    // 反向：每一个**合法**页都必须给出真实窗口，两端落在区间内、且不倒挂
    for (const page of [1, 2, 3]) {
      const inRange = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 1, page });
      const windowFrom = inRange.meta.windowFromLocalDate as string | null;
      const windowTo = inRange.meta.windowToLocalDate as string | null;
      expect(windowFrom).not.toBeNull();
      expect(windowTo).not.toBeNull();
      const fromText = windowFrom as string;
      const toText = windowTo as string;
      expect(fromText >= from).toBe(true);
      expect(toText <= to).toBe(true);
      expect(fromText <= toText).toBe(true);
      expect(fromText).toBe(toText); // pageSize=1 → 每天一页
    }
    // 页号与天一一对应：第 3 页就是区间最早那天（证明窗口不是常量）
    const lastPage = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 1, page: 3 });
    expect(lastPage.meta.windowFromLocalDate).toBe(from);
  });

  it("极大 page 不抛错，仍返回成功信封", async () => {
    const to = "2026-06-05";
    const from = shiftDays(to, -2);
    const result = await list({ fromLocalDate: from, toLocalDate: to, page: 99_999_999 });
    expect(result.meta.page).toBe(99_999_999);
    expect(result.days).toEqual([]);
    expect(result.meta.windowFromLocalDate).toBeNull();
    expect(result.meta.windowToLocalDate).toBeNull();
  });
});

describe("时间侧边界", () => {
  it("完全落在未来的区间返回空结果而不是报错", async () => {
    const from = "2027-01-02";
    const to = "2027-01-12";
    const result = await list({ fromLocalDate: from, toLocalDate: to });
    expect(result.meta.totalDays).toBe(inclusiveDays(from, to));
    expect(result.meta.totalPages).toBe(1);
    expect(result.days).toEqual([]);
  });

  it("切日只认 ctx.timeZone：同一瞬时在 UTC / 上海 / 奥克兰 / 基里巴斯分属不同日期", async () => {
    /**
     * `DEFAULT_TIMEZONE` 只在首次初始化页面当"默认时区"用，**服务层从不读它**；
     * `createServiceContext()` 的缺省 `timeZone` 是 `"UTC"`，不是 owner 时区。
     * 因此这里必须显式传 ctx——生产链路走 `createOwnerContext(owner.timezone)`。
     */
    const instant = new Date("2026-02-10T10:30:00.000Z"); // UTC 10:30 / 沪 18:30 / 奥克兰次日 00:30
    await seedCapture("时区探针", instant);

    const utcDay = await list({ fromLocalDate: "2026-02-10", toLocalDate: "2026-02-10", types: "CAPTURE" }, ctxIn("UTC"));
    expect(utcDay.days).toHaveLength(1);

    const shanghaiDay = await list({ fromLocalDate: "2026-02-10", toLocalDate: "2026-02-10", types: "CAPTURE" }, ctxIn(SH));
    expect(shanghaiDay.days).toHaveLength(1);

    const aucklandSameDay = await list(
      { fromLocalDate: "2026-02-10", toLocalDate: "2026-02-10", types: "CAPTURE" },
      ctxIn("Pacific/Auckland"),
    );
    expect(aucklandSameDay.days).toHaveLength(1);

    const kiritimatiNextDay = await list(
      { fromLocalDate: "2026-02-11", toLocalDate: "2026-02-11", types: "CAPTURE" },
      ctxIn("Pacific/Kiritimati"),
    );
    expect(kiritimatiNextDay.days).toHaveLength(1);
    expect(kiritimatiNextDay.days[0]?.localDate).toBe("2026-02-11");
  });

  it("DST 的 23 小时日与 25 小时日各自只归到自己那一天", async () => {
    const spring = "2026-03-08"; // 纽约 23 小时
    const autumn = "2026-11-01"; // 纽约 25 小时
    await seedCapture("DST-春", new Date("2026-03-08T06:30:00.000Z"));
    await seedCapture("DST-秋", new Date("2026-11-01T05:30:00.000Z"));

    for (const day of [spring, autumn]) {
      const result = await list(
        { fromLocalDate: day, toLocalDate: day, types: "CAPTURE", pageSize: 1 },
        ctxIn("America/New_York"),
      );
      expect(result.meta.windowFromLocalDate).toBe(day);
      expect(result.meta.windowToLocalDate).toBe(day);
      expect(result.days.map((group) => group.localDate)).toEqual([day]);
      expect(result.days[0]?.items).toHaveLength(1);
    }
  });
});

describe("天分页的窗口算术", () => {
  it("92 天按 31 天分页时末页只有 30 天，三页窗口天数之和恰为 92", async () => {
    const to = "2026-08-31";
    const from = shiftDays(to, -91);
    expect(inclusiveDays(from, to)).toBe(92);

    const windows: { from: string; to: string; days: number }[] = [];
    for (const page of [1, 2, 3]) {
      const result = await list({ fromLocalDate: from, toLocalDate: to, pageSize: 31, page });
      expect(result.meta.totalPages).toBe(3);
      const windowFrom = result.meta.windowFromLocalDate;
      const windowTo = result.meta.windowToLocalDate;
      expect(windowFrom).not.toBeNull();
      expect(windowTo).not.toBeNull();
      windows.push({ from: windowFrom as string, to: windowTo as string, days: inclusiveDays(windowFrom as string, windowTo as string) });
    }

    // 末页可短：31 + 31 + 30，**不要**用 `windowTo - windowFrom + 1 === pageSize` 做断言或文案
    expect(windows.map((window) => window.days)).toEqual([31, 31, 30]);
    expect(windows.reduce((sum, window) => sum + window.days, 0)).toBe(92);
    expect(windows[0]?.to).toBe(to);
    expect(windows[2]?.from).toBe(from);
  });

  it("totalPages 恒等于 ceil(totalDays / pageSize)，不会出现 NaN 或 0 以外的退化值", async () => {
    /**
     * `totalDays === 0` 只在"区间退化成空"时可能发生（非法日历日期已被 schema 拒绝，
     * 见 `dates` 的 `localDateSchema`）。此刻 `totalPages` 会是 0，分页方必须短路，
     * 否则会显示「第 1 / 0 页」。这里冻结的是**算术不变量**，不依赖那个退化分支可达。
     */
    const cases: { from: string; to: string; pageSize: number }[] = [
      { from: "2026-10-01", to: "2026-10-01", pageSize: 14 },
      { from: "2026-10-01", to: "2026-10-14", pageSize: 14 },
      { from: "2026-10-01", to: "2026-10-15", pageSize: 14 },
      { from: "2026-10-01", to: "2026-10-31", pageSize: 31 },
      { from: "2026-10-01", to: "2026-12-31", pageSize: 31 },
      { from: "2026-10-01", to: "2026-10-05", pageSize: 1 },
    ];

    for (const query of cases) {
      const result = await list({
        fromLocalDate: query.from,
        toLocalDate: query.to,
        pageSize: query.pageSize,
        types: "CAPTURE",
      });
      expect(result.meta.totalDays).toBe(inclusiveDays(query.from, query.to));
      expect(result.meta.totalPages).toBe(Math.ceil(result.meta.totalDays / query.pageSize));
      expect(Number.isInteger(result.meta.totalPages)).toBe(true);
      expect(result.meta.totalPages).toBeGreaterThan(0);
    }
  });
});

describe("截断", () => {
  it("截断时 count() 次数恰好等于被截断的类型数，TASK 因双路径记 2 次", async () => {
    const day = "2026-03-03";
    const start = localMidnightUtc(day, SH);
    const times = (count: number) =>
      Array.from({ length: count }, (_, index) => new Date(start.getTime() + 2 * 3_600_000 + index * 1_000));

    const project = await db.prisma.project.create({ data: { name: `契约项目-${randomUUID()}` } });
    const goal = await db.prisma.learningGoal.create({
      data: { title: `契约目标-${randomUUID()}`, subject: "数据库" },
    });

    await db.prisma.quickCapture.createMany({
      data: times(201).map((occurredAt, index) => ({
        clientCaptureId: randomUUID(),
        rawText: `契约-CAPTURE-${index}`,
        occurredAt,
      })),
    });
    await db.prisma.studySession.createMany({
      data: times(201).map((occurredAt, index) => ({
        goalId: goal.id,
        content: `契约-STUDY-${index}`,
        durationMinutes: 10,
        occurredAt,
      })),
    });
    await db.prisma.workoutSession.createMany({
      data: times(201).map((occurredAt) => ({ workoutType: "STRENGTH", occurredAt, durationMinutes: 30 })),
    });
    await db.prisma.workLog.createMany({
      data: times(201).map((occurredAt, index) => ({
        projectId: project.id,
        content: `契约-WORK_LOG-${index}`,
        occurredAt,
      })),
    });
    await db.prisma.milestone.createMany({
      data: times(201).map((plannedAt, index) => ({
        projectId: project.id,
        name: `契约-MILESTONE-${index}`,
        plannedAt,
      })),
    });
    await db.prisma.task.createMany({
      data: times(201).map((dueAt, index) => ({ title: `契约-TASK-${index}`, status: "TODO", dueAt })),
    });

    /** 同步 Proxy 计数：**必须同步返回 PrismaPromise**，包成 async 会破坏 `$transaction([...])`。 */
    const calls: string[] = [];
    const proxy = new Proxy(db.prisma, {
      get(target, modelKey, receiver) {
        const model = Reflect.get(target, modelKey, receiver) as unknown;
        if (typeof model !== "object" || model === null) {
          return model as unknown;
        }
        return new Proxy(model as Record<string, unknown>, {
          get(modelTarget, opKey) {
            const op = modelTarget[String(opKey)];
            if (typeof op !== "function") {
              return op;
            }
            return (...args: unknown[]) => {
              calls.push(`${String(modelKey)}.${String(opKey)}`);
              return (op as (...rest: unknown[]) => unknown).apply(modelTarget, args);
            };
          },
        });
      },
    }) as PrismaClient;

    const result = await list({ fromLocalDate: day, toLocalDate: day, pageSize: 1 }, ctxIn(SH, proxy));

    // 六类全部被截断 → 六类各一次 count，TASK 两条 where 各一次 = 7 次，**精确**不多不少
    const countCalls = calls.filter((call) => call.endsWith(".count"));
    expect(countCalls).toHaveLength(7);
    expect(countCalls.filter((call) => call === "task.count")).toHaveLength(2);
    for (const model of ["milestone", "workLog", "workoutSession", "studySession", "quickCapture"]) {
      expect(countCalls.filter((call) => call === `${model}.count`)).toHaveLength(1);
    }

    // 装载次数：TASK 两次（dueAt 非空 / 为空），其余五类各一次
    const findManyCalls = calls.filter((call) => call.endsWith(".findMany"));
    expect(findManyCalls).toHaveLength(7);
    expect(findManyCalls.filter((call) => call === "task.findMany")).toHaveLength(2);

    // 计数各自对应自己的类型，不串味
    expect(result.meta.truncatedWindowCounts).toEqual({
      TASK: 201,
      MILESTONE: 201,
      WORK_LOG: 201,
      WORKOUT: 201,
      STUDY: 201,
      CAPTURE: 201,
    });
  });

  it("没被截断的类型既不出现也不填 0，且不触发 count()", async () => {
    const day = "2026-03-04";
    await seedCapture("未截断-1", atLocalOffset(day, SH, 9 * 3_600_000));

    const calls: string[] = [];
    const proxy = new Proxy(db.prisma, {
      get(target, modelKey, receiver) {
        const model = Reflect.get(target, modelKey, receiver) as unknown;
        if (typeof model !== "object" || model === null) {
          return model as unknown;
        }
        return new Proxy(model as Record<string, unknown>, {
          get(modelTarget, opKey) {
            const op = modelTarget[String(opKey)];
            if (typeof op !== "function") {
              return op;
            }
            return (...args: unknown[]) => {
              calls.push(`${String(modelKey)}.${String(opKey)}`);
              return (op as (...rest: unknown[]) => unknown).apply(modelTarget, args);
            };
          },
        });
      },
    }) as PrismaClient;

    const result = await list({ fromLocalDate: day, toLocalDate: day, types: "CAPTURE" }, ctxIn(SH, proxy));

    expect(result.meta.truncatedTypes).toEqual([]);
    expect(result.meta.truncatedWindowCounts).toEqual({});
    expect(calls.filter((call) => call.endsWith(".count"))).toHaveLength(0);
  });
});

describe("缺省值", () => {
  it("只传 page 不传 from 时 totalPages 恒为 1，第 2 页必然为空（已冻结的契约行为，不是 bug）", async () => {
    /**
     * **这条是契约，不是缺陷，不要"修"它。**
     *
     * `fromLocalDate` 缺省 = `toLocalDate - (pageSize - 1)`，所以不传 `from` 时区间宽度
     * 恰好等于一页 → `totalDays === pageSize` → `totalPages === 1`。于是 `page=2` 越界，
     * 返回空 `days`（且 `windowFrom/To` 为 `null`），**不会报错**。
     *
     * 后果：消费方翻页时必须把 `from`/`to`（以及 `types`、`pageSize`）一并带上，
     * 只递增 `page` 会让用户点「下一页」看到空白页。T30 的翻页链接因此必须由
     * `meta.fromLocalDate` / `meta.toLocalDate` 重建，而不是复用缺省区间。
     */
    for (const pageSize of [1, 14, TIMELINE_MAX_PAGE_SIZE]) {
      const firstPage = await list({ pageSize, types: "CAPTURE" });
      expect(firstPage.meta.totalDays).toBe(pageSize);
      expect(firstPage.meta.totalPages).toBe(1);

      const secondPage = await list({ pageSize, page: 2, types: "CAPTURE" });
      expect(secondPage.meta.totalPages).toBe(1);
      expect(secondPage.days).toEqual([]);
      expect(secondPage.meta.windowFromLocalDate).toBeNull();
      expect(secondPage.meta.windowToLocalDate).toBeNull();
    }
  });

  it("to 缺省为 owner 时区下的今天，from 缺省为 to 往前 pageSize - 1 天", async () => {
    const today = "2026-12-03"; // ctx.now = 2026-12-03T02:00Z → 上海 12-03 10:00
    const result = await list({ types: "CAPTURE" });
    expect(result.meta.toLocalDate).toBe(today);
    expect(result.meta.fromLocalDate).toBe(shiftDays(today, -13));
    expect(result.meta.totalDays).toBe(14);
  });

  it("只传 from 且它晚于缺省的 to 时报 400，而不是静默返回空", async () => {
    await expect(list({ fromLocalDate: "2026-12-20", types: "CAPTURE" })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      status: 400,
    });
  });
});
