import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TIMELINE_TYPES, listTimelineQuerySchema } from "@/modules/timeline/schemas";
import { createServiceContext, type ServiceContext } from "@/server/services/context";
import { timelineService, type TimelineMeta } from "@/server/services/timeline-service";
import type { TestDatabase } from "../helpers/test-db";
import { createTestDatabase } from "../helpers/test-db";

/**
 * T29 时间线的**独立验证套件**（与 `timeline-service.test.ts` 分工不同）。
 *
 * 工程师那份覆盖主链路（六类聚合、DTO 摘要、参数校验、401、单类截断、窗口计数）。
 * 这一份只收「容易静默回归、且一旦回归没人会注意」的口径问题：
 *
 * 1. **`dueAt ?? createdAt` 的排序不可伪造**——用三行构造（A 无截止、B/C 有截止），
 *    让"只按 `dueAt` 排序"的任何 NULL 落端约定都得不到期望顺序；
 * 2. **DST 三日对照**——纽约 2026-03-08（23 小时）、2026-11-01（25 小时）、2026-12-04（24 小时）。
 *    23 小时日抓"当地 0 点 + 24 小时"这类加法算右界；25 小时日抓"按 UTC 切日/固定 24 小时"。
 *    边界用**本文件独立实现**的 `localMidnightUtc`（只依赖 `Intl`）算，不复用 `@/lib/dates`，
 *    否则"实现和被测代码同错"时用例照样绿；
 * 3. **页并集顺序敏感深等**——只验成员不验顺序时，把第 1 页换成末尾两条照样过；
 * 4. **截断集合按回落键取前 200**——而不是按 `dueAt` 取前 200（`dueAt` 为空的会被先丢掉）；
 * 5. **恰好 200 不算截断**——把 `take 201` 探测与"返回条数 === 200 就标记"区分开；
 * 6. **无截断路径不执行 `count()`**——常态查询次数守恒；
 * 7. **六类全爆时并行统计不串味**——计数各自对应自己的类型。
 *
 * 数据隔离：`createTestDatabase()` 每次 `mkdtemp` + `migrate deploy`，**绝不碰**
 * `~/.personal-os-data/personal-os.db`。每个用例用互不重叠的日期区间，共享一个临时库也不互相污染。
 */
let db: TestDatabase;
let shanghaiCtx: ServiceContext;
let newYorkCtx: ServiceContext;

const SH = "Asia/Shanghai";
const NY = "America/New_York";

beforeAll(async () => {
  db = await createTestDatabase();
  shanghaiCtx = createServiceContext({
    prisma: db.prisma,
    timeZone: SH,
    now: new Date("2026-12-03T02:00:00.000Z"),
  });
  newYorkCtx = createServiceContext({
    prisma: db.prisma,
    timeZone: NY,
    now: new Date("2026-12-03T02:00:00.000Z"),
  });
}, 180_000);

afterAll(async () => {
  await db?.cleanup();
});

async function list(
  ctx: ServiceContext,
  overrides: Record<string, unknown> = {},
): Promise<{
  days: { localDate: string; items: { id: string; type: string }[] }[];
  meta: TimelineMeta;
}> {
  return timelineService.list(listTimelineQuerySchema.parse(overrides), ctx);
}

// ---------------------------------------------------------------------------
// 独立的时区工具（只依赖 Intl，不复用 @/lib/dates）
// ---------------------------------------------------------------------------

/** 某个 UTC 瞬时在当前时区的偏移（分钟，东为正）。 */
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
  const get = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asIfUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return Math.round((asIfUtc - instant.getTime()) / 60_000);
}

/** 某时区某本地日期的 `00:00` 对应的 UTC 瞬时（独立实现，两次迭代收敛）。 */
function localMidnightUtc(localDate: string, timeZone: string): Date {
  const [year, month, day] = localDate.split("-").map(Number);
  const naive = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  const first = naive - offsetMinutes(new Date(naive), timeZone) * 60_000;
  const second = naive - offsetMinutes(new Date(first), timeZone) * 60_000;
  return new Date(second);
}

/** `YYYY-MM-DD` 加减天数（纯日期算术）。 */
function shiftDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/** 某本地日期的第 n 个 00:00 之后的毫秒偏移 → UTC 瞬时。 */
function atLocalOffset(localDate: string, timeZone: string, offsetMs: number): Date {
  return new Date(localMidnightUtc(localDate, timeZone).getTime() + offsetMs);
}

// ---------------------------------------------------------------------------
// 种子数据
// ---------------------------------------------------------------------------

function seedTask(title: string, times: { dueAt?: Date | null; createdAt?: Date }) {
  return db.prisma.task.create({
    data: {
      title,
      status: "TODO",
      dueAt: times.dueAt ?? null,
      ...(times.createdAt === undefined ? {} : { createdAt: times.createdAt }),
    },
  });
}

function seedCapture(rawText: string, occurredAt: Date) {
  return db.prisma.quickCapture.create({
    data: { clientCaptureId: randomUUID(), rawText, occurredAt, domain: "WORK" },
  });
}

// ---------------------------------------------------------------------------

describe("T29 独立验证 — TASK 的生效时间 = dueAt ?? createdAt", () => {
  it("三行构造：期望顺序只能由 COALESCE 产生，任何纯 dueAt 排序都拼不出来", async () => {
    /**
     * 假绿判据只有一句：**NULL 行排在非 NULL 行之前**就说明没做回落。
     * SQLite 里 NULL 最小 → `ASC` 默认 NULL 在前（危险）、`DESC` 默认在后（排序上安全）。
     *
     * 但 A/B 两行不够：`NULLS LAST` + 倒序恰好也能得到期望顺序。
     * 加 C 之后，**A 必须落在中间**——而任何纯 `dueAt` 排序都只能把 NULL 放首或尾，
     * 永远得不到"中间"。这才是这组构造不可伪造的原因。
     */
    const a = await seedTask("回落-A", {
      dueAt: null,
      createdAt: atLocalOffset("2026-05-05", SH, 10 * 3_600_000),
    });
    const b = await seedTask("回落-B", {
      dueAt: atLocalOffset("2026-05-04", SH, 10 * 3_600_000),
    });
    const c = await seedTask("回落-C", {
      dueAt: atLocalOffset("2026-05-06", SH, 10 * 3_600_000),
      // C 的 createdAt 极早：若实现误用 createdAt 排序，C 会掉到最后
      createdAt: atLocalOffset("2026-05-01", SH, 1 * 3_600_000),
    });

    const result = await list(shanghaiCtx, {
      fromLocalDate: "2026-05-01",
      toLocalDate: "2026-05-06",
      types: "TASK",
    });

    const ids = result.days.flatMap((day) => day.items.map((item) => item.id));
    expect(ids).toEqual([c.id, a.id, b.id]);
    // 三条各自落在"生效时间"那天，而不是创建那天
    expect(result.days.map((day) => day.localDate)).toEqual([
      "2026-05-06",
      "2026-05-05",
      "2026-05-04",
    ]);
  });

  it("同一毫秒的两条按 id 升序（只造毫秒不同的两条，单键排序也能过）", async () => {
    const sameInstant = atLocalOffset("2026-06-20", SH, 9 * 3_600_000);
    const first = await seedCapture("同毫秒-甲", sameInstant);
    const second = await seedCapture("同毫秒-乙", sameInstant);

    const result = await list(shanghaiCtx, {
      fromLocalDate: "2026-06-20",
      toLocalDate: "2026-06-20",
      types: "CAPTURE",
    });

    const ids = result.days[0]?.items.map((item) => item.id) ?? [];
    // id 升序：靠 `id asc` 这个二级键，而不是插入顺序或随机顺序
    expect(ids).toEqual([first.id, second.id].sort());
  });
});

describe("T29 独立验证 — DST 三日对照（切日是当地日历日，不是 24 小时）", () => {
  it("独立边界函数自检：纽约 2026 年的 23 小时日 / 25 小时日 / 普通日", () => {
    // 先钉住本文件自己的时区工具，否则后面三条"通过"可能只是工具错了
    expect(localMidnightUtc("2026-03-08", NY).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(localMidnightUtc("2026-03-09", NY).toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(localMidnightUtc("2026-11-01", NY).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(localMidnightUtc("2026-11-02", NY).toISOString()).toBe("2026-11-02T05:00:00.000Z");
    expect(localMidnightUtc("2026-12-04", NY).toISOString()).toBe("2026-12-04T05:00:00.000Z");
    expect(localMidnightUtc("2026-12-05", NY).toISOString()).toBe("2026-12-05T05:00:00.000Z");

    // 当天长度：23h / 25h / 24h
    const dayLength = (date: string): number =>
      localMidnightUtc(shiftDays(date, 1), NY).getTime() - localMidnightUtc(date, NY).getTime();
    expect(dayLength("2026-03-08")).toBe(23 * 3_600_000);
    expect(dayLength("2026-11-01")).toBe(25 * 3_600_000);
    expect(dayLength("2026-12-04")).toBe(24 * 3_600_000);
  });

  it.each([
    // 23 小时日：当地 02:00 那小时不存在；"0 点 + 24h" 会把次日 00:00 多算进来
    { date: "2026-03-08", label: "DST 开始（23 小时）" },
    // 25 小时日：当天有 25 小时；"0 点 + 24h" 会漏掉最后一小时
    { date: "2026-11-01", label: "DST 结束（25 小时）" },
    // 对照组：普通日，前两条若"恰好"过，这一条防止是巧合
    { date: "2026-12-04", label: "普通日（24 小时）" },
  ])("$label：左右边界都按当地日历日切（$date）", async ({ date }) => {
    const start = localMidnightUtc(date, NY);
    const end = localMidnightUtc(shiftDays(date, 1), NY);

    // 四个落点：日界前一毫秒、日界、日界后一日减一毫秒、次日日界
    const beforeById = await seedCapture(`前一日最后一毫秒-${date}`, new Date(start.getTime() - 1));
    const firstById = await seedCapture(`当日第一毫秒-${date}`, start);
    const lastById = await seedCapture(`当日最后一毫秒-${date}`, new Date(end.getTime() - 1));
    const nextById = await seedCapture(`次日第一毫秒-${date}`, end);

    const result = await list(newYorkCtx, {
      fromLocalDate: date,
      toLocalDate: date,
      types: "CAPTURE",
    });

    const ids = result.days.flatMap((day) => day.items.map((item) => item.id));
    expect(ids).toEqual([lastById.id, firstById.id]);
    expect(ids).not.toContain(beforeById.id);
    expect(ids).not.toContain(nextById.id);
    expect(result.days[0]?.localDate).toBe(date);
  });

  it("owner 时区决定分组：同一 UTC 瞬时在上海与纽约属于不同的 localDate", async () => {
    // 2026-12-05T02:00Z = 上海 12-05 10:00 / 纽约 12-04 21:00
    const capture = await seedCapture("跨时区同瞬时", new Date("2026-12-05T02:00:00.000Z"));

    const inShanghai = await list(shanghaiCtx, {
      fromLocalDate: "2026-12-05",
      toLocalDate: "2026-12-05",
      types: "CAPTURE",
    });
    const inNewYork = await list(newYorkCtx, {
      fromLocalDate: "2026-12-04",
      toLocalDate: "2026-12-04",
      types: "CAPTURE",
    });

    expect(inShanghai.days[0]?.localDate).toBe("2026-12-05");
    expect(inShanghai.days[0]?.items.map((item) => item.id)).toContain(capture.id);
    expect(inNewYork.days[0]?.localDate).toBe("2026-12-04");
    expect(inNewYork.days[0]?.items.map((item) => item.id)).toContain(capture.id);
  });
});

describe("T29 独立验证 — 以「天」为单位的分页", () => {
  it("页并集：顺序敏感深等；空天占页但不进 days；越界页不报截断", async () => {
    /**
     * 构造：第 1、3 天各有两条，**中间那天故意留空**。
     * 这一留空同时证三件事：
     * - `totalDays` 是**日历天**（3），不是"有内容的天"（2）——按后者实现会得 totalPages=2；
     * - 空天不进 `days`（各页 `days` 条数合计 = 2）；
     * - 第 2 页返回空 `days` 且窗口恰是中间那天，钉住"按日历天切窗口"。
     */
    const tenth = await seedCapture("并集-10-早", atLocalOffset("2026-06-10", SH, 9 * 3_600_000));
    const tenthLate = await seedCapture(
      "并集-10-晚",
      atLocalOffset("2026-06-10", SH, 18 * 3_600_000),
    );
    const twelfth = await seedCapture("并集-12-早", atLocalOffset("2026-06-12", SH, 9 * 3_600_000));
    const twelfthLate = await seedCapture(
      "并集-12-晚",
      atLocalOffset("2026-06-12", SH, 18 * 3_600_000),
    );

    const base = {
      fromLocalDate: "2026-06-10",
      toLocalDate: "2026-06-12",
      types: "CAPTURE",
      pageSize: 1,
    } as const;

    const page1 = await list(shanghaiCtx, { ...base, page: 1 });
    const page2 = await list(shanghaiCtx, { ...base, page: 2 });
    const page3 = await list(shanghaiCtx, { ...base, page: 3 });
    const page4 = await list(shanghaiCtx, { ...base, page: 4 });

    expect(page1.meta.totalDays).toBe(3);
    expect(page1.meta.totalPages).toBe(3);

    // 第 1 页 = 最新那天；第 3 页 = 最早那天；中间空天单独占一页
    expect(page1.days.map((day) => day.localDate)).toEqual(["2026-06-12"]);
    expect(page2.days).toEqual([]);
    expect(page3.days.map((day) => day.localDate)).toEqual(["2026-06-10"]);

    // 空页的窗口仍是"中间那天"，不是被跳过或退化成别的天
    expect(page2.meta.windowFromLocalDate).toBe("2026-06-11");
    expect(page2.meta.windowToLocalDate).toBe("2026-06-11");

    // 顺序敏感：按页码拼起来必须与期望的完整序列深等（只比成员会放过"页内换序"）
    const sequence = [page1, page2, page3].flatMap((page) =>
      page.days.flatMap((day) => day.items.map((item) => item.id)),
    );
    expect(sequence).toEqual([twelfthLate.id, twelfth.id, tenthLate.id, tenth.id]);
    // 诊断器：序列不等时，一眼看出是"重复"还是"遗漏"
    expect(sequence).toHaveLength(4);
    expect(new Set(sequence).size).toBe(4);

    // 各页 days 条数合计 = 有内容的天数（2），≠ totalDays（3）
    const daysWithContent = [page1, page2, page3].reduce((sum, page) => sum + page.days.length, 0);
    expect(daysWithContent).toBe(2);

    // 越界页：空 days + meta 完整 + 不报截断（空页永远不该出现"仅显示最近 200 条"）
    expect(page4.days).toEqual([]);
    expect(page4.meta.totalDays).toBe(3);
    expect(page4.meta.totalPages).toBe(3);
    expect(page4.meta.truncatedTypes).toEqual([]);
    expect(page4.meta.truncatedWindowCounts).toEqual({});
  });
});

describe("T29 独立验证 — 单类截断", () => {
  it("截断集按回落键取前 200：dueAt 为空的 60 条本该在最前，一条都不能丢", async () => {
    /**
     * 260 条 TASK 全部落在同一天（同一页窗口，否则 `truncatedTypes` 会是空的）：
     * - 200 条有 `dueAt`，从当地 02:00 起每条 +1 分钟；
     * - 60 条 `dueAt` 为空、`createdAt` 在当地 06:00 之后（**晚于所有 dueAt**）。
     *
     * 按回落键排序，这 60 条应占据最前面。而"先按 `dueAt desc` 取 200 再回落排序"的实现
     * 会在取数那一刻把它们全丢掉（NULL 在 DESC 下排最后）——这才是 TASK 双查询真正的风险点。
     */
    const date = "2026-07-15";
    const project = await db.prisma.project.create({ data: { name: `截断项目-${randomUUID()}` } });
    const dayStart = localMidnightUtc(date, SH);

    const scheduled = await Promise.all(
      Array.from({ length: 200 }, (_, index) =>
        seedTask(`截断-有截止-${index}`, {
          dueAt: new Date(dayStart.getTime() + 2 * 3_600_000 + index * 60_000),
        }),
      ),
    );
    const unscheduled = await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        seedTask(`截断-无截止-${index}`, {
          dueAt: null,
          createdAt: new Date(dayStart.getTime() + 6 * 3_600_000 + index * 1_000),
        }),
      ),
    );
    // 恰好 200 条的里程碑：不能被标记截断（区分 `take 201` 探测与"返回条数 === 200 就标记"）
    await db.prisma.milestone.createMany({
      data: Array.from({ length: 200 }, (_, index) => ({
        projectId: project.id,
        name: `截断里程碑-${index}`,
        plannedAt: new Date(dayStart.getTime() + 7 * 3_600_000 + index * 1_000),
      })),
    });

    const result = await list(shanghaiCtx, {
      fromLocalDate: date,
      toLocalDate: date,
      pageSize: 1,
    });

    const meta: TimelineMeta = result.meta;
    expect(meta.truncatedTypes).toEqual(["TASK"]);
    // 精确**总条数**（不是被丢弃的 60 条）
    expect(meta.truncatedWindowCounts).toEqual({ TASK: 260 });
    // 派生量：丢弃 = 总数 - 保留上限。负数说明计数口径被翻成了"丢弃数"
    const dropped = 260 - 200;
    expect(dropped).toBe(60);
    expect((meta.truncatedWindowCounts.TASK ?? 0) - 200).toBeGreaterThanOrEqual(0);

    const taskItems = result.days
      .flatMap((day) => day.items)
      .filter((item) => item.type === "TASK");
    expect(taskItems).toHaveLength(200);

    const retained = new Set(taskItems.map((item) => item.id));
    // 60 条"无截止但更新"的全部保留
    for (const task of unscheduled) {
      expect(retained.has(task.id)).toBe(true);
    }
    // 留在里面的有截止任务，必须是最新的 140 条（index 60..199），最早的 60 条应被截掉
    for (const [index, task] of scheduled.entries()) {
      if (index < 60) {
        expect(retained.has(task.id)).toBe(false);
      } else {
        expect(retained.has(task.id)).toBe(true);
      }
    }

    // 恰好 200 条的里程碑不截断：不进 truncatedTypes，也不进计数对象（不填 0）
    expect(meta.truncatedTypes).not.toContain("MILESTONE");
    expect(meta.truncatedWindowCounts.MILESTONE).toBeUndefined();
    expect(
      result.days.flatMap((day) => day.items).filter((item) => item.type === "MILESTONE"),
    ).toHaveLength(200);
  });

  it("恰好 200 条不截断、201 条截断且计数精确为 201", async () => {
    const exactly = "2026-08-01";
    const over = "2026-08-02";
    const exactlyStart = localMidnightUtc(exactly, SH);
    const overStart = localMidnightUtc(over, SH);

    await db.prisma.quickCapture.createMany({
      data: Array.from({ length: 200 }, (_, index) => ({
        clientCaptureId: randomUUID(),
        rawText: `刚好 200-${index}`,
        occurredAt: new Date(exactlyStart.getTime() + 9 * 3_600_000 + index * 1_000),
      })),
    });
    await db.prisma.quickCapture.createMany({
      data: Array.from({ length: 201 }, (_, index) => ({
        clientCaptureId: randomUUID(),
        rawText: `超过 201-${index}`,
        occurredAt: new Date(overStart.getTime() + 9 * 3_600_000 + index * 1_000),
      })),
    });

    const exactlyResult = await list(shanghaiCtx, {
      fromLocalDate: exactly,
      toLocalDate: exactly,
      types: "CAPTURE",
      pageSize: 1,
    });
    expect(exactlyResult.meta.truncatedTypes).toEqual([]);
    expect(exactlyResult.meta.truncatedWindowCounts).toEqual({});
    expect(exactlyResult.days[0]?.items).toHaveLength(200);

    const overResult = await list(shanghaiCtx, {
      fromLocalDate: over,
      toLocalDate: over,
      types: "CAPTURE",
      pageSize: 1,
    });
    expect(overResult.meta.truncatedTypes).toEqual(["CAPTURE"]);
    // 精确总数，不是「>200」这种模糊值
    expect(overResult.meta.truncatedWindowCounts).toEqual({ CAPTURE: 201 });
    expect(overResult.days[0]?.items).toHaveLength(200);
  });

  it("TASK 双路径同口径：createdAt 落在窗口外的「无截止」任务不计入总数", async () => {
    /**
     * 工程师已覆盖"两路都要计进"（201 + 2 = 203）。这里补**反向**：
     * `dueAt` 为空且 `createdAt` 落在窗口**外**的任务，既不该出现在列表里，
     * 也不该进 `truncatedWindowCounts`——否则计数比列表多，用户看到的"共 N 条"是假的。
     */
    const inside = "2026-09-01";
    const outsideDay = "2026-09-10";
    const insideStart = localMidnightUtc(inside, SH);
    const outsideStart = localMidnightUtc(outsideDay, SH);

    await db.prisma.task.createMany({
      data: Array.from({ length: 201 }, (_, index) => ({
        title: `双路径-有截止-${index}`,
        status: "TODO",
        dueAt: new Date(insideStart.getTime() + 2 * 3_600_000 + index * 1_000),
      })),
    });
    // 窗口内 2 条（应当计入）
    await Promise.all([
      seedTask("双路径-无截止-窗口内-1", {
        dueAt: null,
        createdAt: new Date(insideStart.getTime() + 10 * 3_600_000),
      }),
      seedTask("双路径-无截止-窗口内-2", {
        dueAt: null,
        createdAt: new Date(insideStart.getTime() + 11 * 3_600_000),
      }),
    ]);
    // 窗口外 3 条（不该计入、也不该出现）
    const outsideTasks = await Promise.all(
      Array.from({ length: 3 }, (_, index) =>
        seedTask(`双路径-无截止-窗口外-${index}`, {
          dueAt: null,
          createdAt: new Date(outsideStart.getTime() + (10 + index) * 3_600_000),
        }),
      ),
    );

    const result = await list(shanghaiCtx, {
      fromLocalDate: inside,
      toLocalDate: inside,
      types: "TASK",
      pageSize: 1,
    });

    expect(result.meta.truncatedTypes).toEqual(["TASK"]);
    expect(result.meta.truncatedWindowCounts).toEqual({ TASK: 203 });

    const ids = new Set(result.days.flatMap((day) => day.items.map((item) => item.id)));
    for (const task of outsideTasks) {
      expect(ids.has(task.id)).toBe(false);
    }
  });

  it("六类全爆：并行统计不串味，truncatedTypes 顺序与计数各自对应自己的类型", async () => {
    const date = "2026-02-10";
    const start = localMidnightUtc(date, SH);
    const project = await db.prisma.project.create({ data: { name: `全爆项目-${randomUUID()}` } });
    const goal = await db.prisma.learningGoal.create({
      data: { title: `全爆目标-${randomUUID()}`, subject: "数据库" },
    });

    /** 六类各造不同的条数：数值互不相同，交叉串味一眼就能看出来。 */
    const plan: { type: (typeof TIMELINE_TYPES)[number]; total: number }[] = [
      { type: "CAPTURE", total: 201 },
      { type: "STUDY", total: 202 },
      { type: "WORKOUT", total: 203 },
      { type: "WORK_LOG", total: 204 },
      { type: "MILESTONE", total: 205 },
      { type: "TASK", total: 206 },
    ];

    for (const entry of plan) {
      const times = Array.from(
        { length: entry.total },
        (_, index) => new Date(start.getTime() + 2 * 3_600_000 + index * 1_000),
      );
      if (entry.type === "CAPTURE") {
        await db.prisma.quickCapture.createMany({
          data: times.map((occurredAt, index) => ({
            clientCaptureId: randomUUID(),
            rawText: `全爆-${entry.type}-${index}`,
            occurredAt,
          })),
        });
      } else if (entry.type === "STUDY") {
        await db.prisma.studySession.createMany({
          data: times.map((occurredAt, index) => ({
            goalId: goal.id,
            content: `全爆-${entry.type}-${index}`,
            durationMinutes: 10,
            occurredAt,
          })),
        });
      } else if (entry.type === "WORKOUT") {
        await db.prisma.workoutSession.createMany({
          data: times.map((occurredAt) => ({
            workoutType: "STRENGTH",
            occurredAt,
            durationMinutes: 30,
          })),
        });
      } else if (entry.type === "WORK_LOG") {
        await db.prisma.workLog.createMany({
          data: times.map((occurredAt, index) => ({
            projectId: project.id,
            content: `全爆-${entry.type}-${index}`,
            occurredAt,
          })),
        });
      } else if (entry.type === "MILESTONE") {
        await db.prisma.milestone.createMany({
          data: times.map((plannedAt, index) => ({
            projectId: project.id,
            name: `全爆-${entry.type}-${index}`,
            plannedAt,
          })),
        });
      } else {
        await db.prisma.task.createMany({
          data: times.map((dueAt, index) => ({
            title: `全爆-${entry.type}-${index}`,
            status: "TODO",
            dueAt,
          })),
        });
      }
    }

    const result = await list(shanghaiCtx, {
      fromLocalDate: date,
      toLocalDate: date,
      pageSize: 1,
    });

    // 顺序 = `TIMELINE_TYPES` 的顺序（无重复、无丢失、无重排）
    expect(result.meta.truncatedTypes).toEqual([...TIMELINE_TYPES]);
    expect(Object.keys(result.meta.truncatedWindowCounts).sort()).toEqual(
      [...TIMELINE_TYPES].sort(),
    );
    const expectedCounts = Object.fromEntries(
      plan.map((entry) => [entry.type, entry.total]),
    ) as Record<string, number>;
    expect(result.meta.truncatedWindowCounts).toEqual(expectedCounts);
    // 每类各自只保留 200 条
    for (const entry of plan) {
      const items = result.days
        .flatMap((day) => day.items)
        .filter((item) => item.type === entry.type);
      expect(items).toHaveLength(200);
    }
  });
});

describe("T29 独立验证 — 查询次数守恒", () => {
  it("无截断时 count() 闭包不执行：常态 7 次查询、0 次 count", async () => {
    /**
     * `countTotal` 是惰性闭包，只在 `truncated === true` 时被调用。
     * 这条用同步 Proxy 计数验证——**必须同步返回 PrismaPromise**，包成 async 会让
     * `$transaction([...])` 报「All elements need to be Prisma Client promises」。
     */
    const date = "2026-10-05";
    const start = localMidnightUtc(date, SH);
    const project = await db.prisma.project.create({ data: { name: "查询计数项目" } });

    await seedCapture("计数-1", new Date(start.getTime() + 9 * 3_600_000));
    await seedCapture("计数-2", new Date(start.getTime() + 10 * 3_600_000));
    await db.prisma.workLog.create({
      data: {
        projectId: project.id,
        content: "计数日志",
        occurredAt: new Date(start.getTime() + 11 * 3_600_000),
      },
    });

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

    const countingCtx = createServiceContext({
      prisma: proxy,
      timeZone: SH,
      now: new Date("2026-12-03T02:00:00.000Z"),
    });

    await list(countingCtx, { fromLocalDate: date, toLocalDate: date });

    // TASK 两条（有截止 / 无截止兜底）+ 其余五类各一条 = 7 次 findMany
    expect(calls.filter((call) => call.endsWith(".findMany"))).toHaveLength(7);
    expect(calls.filter((call) => call.endsWith(".count"))).toHaveLength(0);
  });
});
