import "server-only";
import { addLocalDays, diffLocalDays, localDayRange, toLocalDate } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import {
  captureTimelineItem,
  milestoneTimelineItem,
  studyTimelineItem,
  taskTimelineItem,
  workLogTimelineItem,
  workoutTimelineItem,
  type TimelineDayDto,
  type TimelineItemDto,
} from "@/modules/timeline/dto";
import {
  TIMELINE_MAX_RANGE_DAYS,
  TIMELINE_TYPES,
  type ListTimelineQuery,
  type TimelineType,
} from "@/modules/timeline/schemas";
import type { PrismaClient } from "@/generated/prisma/client";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * 时间线服务（phase2-design.md §3.3 / T29，决策 D1：实时聚合，不依赖 `ActivityEvent`）。
 *
 * 四条实现要点：
 * 1. **每类一次查询**（TASK 因为 `dueAt ?? createdAt` 需要两次），全部 `take 201`
 *    —— 多取 1 条只为判断"是否被截断"，取到 200 条就 `slice(0, 200)`；
 * 2. **不做 N+1**：关联字段（项目名 / 目标名 / 动作组数）都用 `select` 内联或 `_count`；
 * 3. **时区只认owner**：区间边界用 `localDayRange`（UTC 半开区间），分组键用
 *    `toLocalDate(itemTime, ctx.timeZone)`；不碰 UTC 日界，也不读进程时区；
 * 4. **分页以天为单位**：`page` 是第几页天，窗口从 `toLocalDate` 往回数，
 *    只查当前窗口内的数据（不把整个区间拉进内存）。
 *
 * 排序：生效时间 `desc` + `id asc`（同一时刻的稳定性），再按 `localDate` 分组；
 * 组内保持倒序。
 */

/** 单类硬上限（施工图 §3.3：`take` 上限 200）。 */
const TYPE_ITEM_LIMIT = 200;
/** 多取一条用于判断截断。 */
const TYPE_ITEM_PROBE = TYPE_ITEM_LIMIT + 1;

export type TimelineMeta = {
  page: number;
  pageSize: number;
  /** 整个查询区间的日历天数（含首尾），不是"有内容的天数"。 */
  totalDays: number;
  totalPages: number;
  /** 解析默认值后的实际区间（`fromLocalDate` 缺省 = `to - (pageSize - 1)`）。 */
  fromLocalDate: string;
  toLocalDate: string;
  /**
   * 当前页实际查询的日期窗口（会被区间裁剪）。
   *
   * **越界页是 `null`**：`page > totalPages`、或窗口整个落在 `fromLocalDate` 之前时，
   * 这一页没有"窗口"这回事。早先的实现会把窗口起点钳到 `fromLocalDate` 却不动终点，
   * 于是越界页拿到的是**区间倒挂**的假区间（`2026-12-01..2026-08-27`）——
   * 那比直接承认"没有窗口"更糟，因为调用方没法判断它是不是真的。
   * 因此这里放宽成可空，越界页显式给 `null`。
   */
  windowFromLocalDate: string | null;
  windowToLocalDate: string | null;
  /** 命中超过 200 条而被截断的类型（快速判断用）。 */
  truncatedTypes: TimelineType[];
  /**
   * 被截断类型在**当前页窗口内**（`windowFromLocalDate..windowToLocalDate`）的精确总条数；
   * 没被截断的类型不出现，也不填 0。
   *
   * 口径特别说明：这是**窗口内**的总数，**不是** `fromLocalDate..toLocalDate` 的总数。
   * 例如查 30 天、`pageSize=14` 时第 1 页只覆盖最近 14 天，某类在 14 天内 260 条、
   * 30 天内共 400 条，这里给的是 260 —— 与"仅显示最近 200 条，共 260 条"这句提示对得上，
   * 不会让人误读成"30 天一共 260 条"。字段名里的 `Window` 就是为了让这个口径不用靠注释传播。
   *
   * 只有 `truncatedTypes` 里出现的类型才会算，因此常态下是 0 次 count 查询。
   */
  truncatedWindowCounts: Partial<Record<TimelineType, number>>;
};

export type TimelineResult = {
  days: TimelineDayDto[];
  meta: TimelineMeta;
};

/**
 * 单类装载结果。
 *
 * `countTotal` 是"精确总数"的惰性查询：只在 `truncated === true` 时才会被调用，
 * 且它的 where **必须与 `findMany` 完全同口径**（同区间、同 `dueAt`/`createdAt` 分流），
 * 否则会出现"数了但数错"。
 */
type LoadResult = {
  items: TimelineItemDto[];
  truncated: boolean;
  countTotal: () => Promise<number>;
};

function finish(
  items: TimelineItemDto[],
  fetchedCount: number,
  countTotal: () => Promise<number>,
): LoadResult {
  return {
    items: items.slice(0, TYPE_ITEM_LIMIT),
    truncated: fetchedCount > TYPE_ITEM_LIMIT,
    countTotal,
  };
}

/** 生效时间倒序、同一时刻按 id 升序（保证跨次请求稳定）。 */
function compareItems(a: TimelineItemDto, b: TimelineItemDto): number {
  if (a.occurredAt !== b.occurredAt) {
    return a.occurredAt < b.occurredAt ? 1 : -1;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

type WindowRange = { startUtc: Date; endUtcExclusive: Date };

/**
 * 任务：`dueAt` 落在窗口内的 + `dueAt` 为空且 `createdAt` 落在窗口内的。
 *
 * Prisma 的 `orderBy` 不能对 `COALESCE(dueAt, createdAt)` 排序（SQLite 也没有窗口函数可用
 * 到 Prisma 原生查询里），所以拆成两次查询各自按"自己的生效时间"倒序，再在内存里归并：
 * - 两次各取 201 条，合并最多 402 条；
 * - 因为每个子集都是按自己的生效时间排好序的，**全局前 200 必然落在"各子集前 200"的并集里**
 *   （若某条不在子集前 200，则它在本子集内已有 200 条更晚的，全局也进不了前 200）；
 * - 归并后再统一 `slice(0, 200)`，截断判断看合并后长度是否 > 200。
 * - 被截断时补一次 `count()`：两个分流条件互斥（`dueAt` 非空 / 为空），
 *   所以 `count(有截止) + count(无截止)` 就是该类的精确总数，与 `findMany` 同口径。
 */
async function loadTasks(prisma: PrismaClient, range: WindowRange, timeZone: string): Promise<LoadResult> {
  const select = {
    id: true,
    title: true,
    status: true,
    dueAt: true,
    createdAt: true,
  } as const;

  const rangeFilter = { gte: range.startUtc, lt: range.endUtcExclusive };
  const scheduledWhere = { dueAt: rangeFilter };
  const unscheduledWhere = { dueAt: null, createdAt: rangeFilter };

  const [scheduled, unscheduled] = await Promise.all([
    prisma.task.findMany({
      where: scheduledWhere,
      select,
      orderBy: [{ dueAt: "desc" }, { id: "asc" }],
      take: TYPE_ITEM_PROBE,
    }),
    prisma.task.findMany({
      where: unscheduledWhere,
      select,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: TYPE_ITEM_PROBE,
    }),
  ]);

  const merged = [...scheduled, ...unscheduled].sort((left, right) => {
    const leftAt = (left.dueAt ?? left.createdAt).getTime();
    const rightAt = (right.dueAt ?? right.createdAt).getTime();
    if (leftAt !== rightAt) {
      return rightAt - leftAt;
    }
    if (left.id === right.id) {
      return 0;
    }
    return left.id < right.id ? -1 : 1;
  });

  const countTotal = async (): Promise<number> => {
    const [scheduledCount, unscheduledCount] = await Promise.all([
      prisma.task.count({ where: scheduledWhere }),
      prisma.task.count({ where: unscheduledWhere }),
    ]);
    return scheduledCount + unscheduledCount;
  };

  return finish(
    merged.map((row) => taskTimelineItem(row, timeZone)),
    merged.length,
    countTotal,
  );
}

async function loadMilestones(
  prisma: PrismaClient,
  range: WindowRange,
  timeZone: string,
): Promise<LoadResult> {
  const where = { plannedAt: { gte: range.startUtc, lt: range.endUtcExclusive } };
  const rows = await prisma.milestone.findMany({
    where,
    select: {
      id: true,
      name: true,
      plannedAt: true,
      project: { select: { name: true } },
    },
    orderBy: [{ plannedAt: "desc" }, { id: "asc" }],
    take: TYPE_ITEM_PROBE,
  });

  const items = rows.flatMap((row) =>
    // `plannedAt` 为空的里程碑不进时间线（施工图 §3.3：时间为空直接跳过）
    row.plannedAt === null
      ? []
      : [milestoneTimelineItem({ ...row, plannedAt: row.plannedAt }, timeZone)],
  );

  return finish(items, rows.length, () => prisma.milestone.count({ where }));
}

async function loadWorkLogs(
  prisma: PrismaClient,
  range: WindowRange,
  timeZone: string,
): Promise<LoadResult> {
  const where = { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } };
  const rows = await prisma.workLog.findMany({
    where,
    select: {
      id: true,
      content: true,
      occurredAt: true,
      project: { select: { name: true } },
    },
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
    take: TYPE_ITEM_PROBE,
  });

  return finish(
    rows.map((row) => workLogTimelineItem(row, timeZone)),
    rows.length,
    () => prisma.workLog.count({ where }),
  );
}

async function loadWorkouts(
  prisma: PrismaClient,
  range: WindowRange,
  timeZone: string,
): Promise<LoadResult> {
  const rows = await prisma.workoutSession.findMany({
    where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
    select: {
      id: true,
      workoutType: true,
      occurredAt: true,
      durationMinutes: true,
      // 组数用 `_count` 取，不把动作组整行拉回来（避免 N+1 与无用载荷）
      _count: { select: { sets: true } },
    },
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
    take: TYPE_ITEM_PROBE,
  });

  return finish(
    rows.map((row) => workoutTimelineItem(row, timeZone)),
    rows.length,
    () =>
      prisma.workoutSession.count({
        where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
      }),
  );
}

async function loadStudySessions(
  prisma: PrismaClient,
  range: WindowRange,
  timeZone: string,
): Promise<LoadResult> {
  const rows = await prisma.studySession.findMany({
    where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
    select: {
      id: true,
      content: true,
      occurredAt: true,
      durationMinutes: true,
      goal: { select: { title: true } },
    },
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
    take: TYPE_ITEM_PROBE,
  });

  return finish(
    rows.map((row) => studyTimelineItem(row, timeZone)),
    rows.length,
    () =>
      prisma.studySession.count({
        where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
      }),
  );
}

async function loadCaptures(
  prisma: PrismaClient,
  range: WindowRange,
  timeZone: string,
): Promise<LoadResult> {
  const rows = await prisma.quickCapture.findMany({
    where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
    select: { id: true, rawText: true, domain: true, occurredAt: true },
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
    take: TYPE_ITEM_PROBE,
  });

  return finish(
    rows.map((row) => captureTimelineItem(row, timeZone)),
    rows.length,
    () =>
      prisma.quickCapture.count({
        where: { occurredAt: { gte: range.startUtc, lt: range.endUtcExclusive } },
      }),
  );
}

/** 按 `localDate` 分组；天数与组内顺序都保持"新 → 旧"。 */
function groupByDay(items: readonly TimelineItemDto[]): TimelineDayDto[] {
  const buckets = new Map<string, TimelineItemDto[]>();
  for (const item of items) {
    const bucket = buckets.get(item.localDate);
    if (bucket === undefined) {
      buckets.set(item.localDate, [item]);
    } else {
      bucket.push(item);
    }
  }

  return [...buckets.entries()]
    .sort((left, right) => {
      if (left[0] === right[0]) {
        return 0;
      }
      return left[0] < right[0] ? 1 : -1;
    })
    .map(([localDate, group]) => ({ localDate, items: group }));
}

export const timelineService = {
  async list(
    query: ListTimelineQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<TimelineResult> {
    const today = toLocalDate(ctx.now, ctx.timeZone);
    const toLocalDateValue = query.toLocalDate ?? today;
    const fromLocalDateValue =
      query.fromLocalDate ?? addLocalDays(toLocalDateValue, -(query.pageSize - 1));

    if (fromLocalDateValue > toLocalDateValue) {
      const message = "开始日期不能晚于结束日期";
      throw AppError.validation(message, {
        field: "fromLocalDate",
        fieldErrors: { fromLocalDate: [message] },
      });
    }

    const totalDays = diffLocalDays(toLocalDateValue, fromLocalDateValue) + 1;
    if (totalDays > TIMELINE_MAX_RANGE_DAYS) {
      const message = `时间线区间最多 ${TIMELINE_MAX_RANGE_DAYS} 天`;
      throw AppError.validation(message, {
        field: "fromLocalDate",
        fieldErrors: { fromLocalDate: [message] },
      });
    }

    const totalPages = Math.ceil(totalDays / query.pageSize);
    // 第 1 页是最近的 pageSize 天，往后的页依次向前推
    const windowEnd = addLocalDays(toLocalDateValue, -(query.page - 1) * query.pageSize);
    const rawWindowStart = addLocalDays(windowEnd, -(query.pageSize - 1));
    const windowStart = rawWindowStart < fromLocalDateValue ? fromLocalDateValue : rawWindowStart;

    // 与"窗口"无关的部分：越界页也要原样带回去，前端靠 totalPages / page 判断翻页按钮
    const metaBase = {
      page: query.page,
      pageSize: query.pageSize,
      totalDays,
      totalPages,
      fromLocalDate: fromLocalDateValue,
      toLocalDate: toLocalDateValue,
    };

    // 页数越界或窗口整个落在区间之前：返回空列表，不补空天、不造假数据
    if (query.page > totalPages || windowEnd < fromLocalDateValue) {
      return {
        days: [],
        meta: {
          ...metaBase,
          // 越界页没有窗口：显式 null，不要钳一个倒挂的区间出来
          windowFromLocalDate: null,
          windowToLocalDate: null,
          truncatedTypes: [],
          truncatedWindowCounts: {},
        },
      };
    }

    const range: WindowRange = {
      startUtc: localDayRange(windowStart, ctx.timeZone).startUtc,
      endUtcExclusive: localDayRange(windowEnd, ctx.timeZone).endUtcExclusive,
    };

    const selectedTypes = query.types ?? TIMELINE_TYPES;
    const loaders: Record<
      TimelineType,
      (prisma: PrismaClient, window: WindowRange, timeZone: string) => Promise<LoadResult>
    > = {
      TASK: loadTasks,
      MILESTONE: loadMilestones,
      WORK_LOG: loadWorkLogs,
      WORKOUT: loadWorkouts,
      STUDY: loadStudySessions,
      CAPTURE: loadCaptures,
    };

    // 六类各一次查询，并行；只跑被 `types` 选中的类型
    const results = await Promise.all(
      selectedTypes.map((type) => loaders[type](ctx.prisma, range, ctx.timeZone)),
    );

    // 只有被截断的类型才补精确计数（常态 0 次）；六类全爆时并行，不串行往返
    const truncatedEntries = selectedTypes.flatMap((type, index) => {
      const result = results[index];
      return result === undefined || !result.truncated ? [] : [{ type, result }];
    });
    const truncatedCounts = await Promise.all(
      truncatedEntries.map(async ({ type, result }) => [type, await result.countTotal()] as const),
    );

    const truncatedTypes = truncatedEntries.map((entry) => entry.type);
    const truncatedWindowCounts: Partial<Record<TimelineType, number>> =
      Object.fromEntries(truncatedCounts);

    const items = results.flatMap((result) => result.items).sort(compareItems);

    return {
      days: groupByDay(items),
      meta: {
        ...metaBase,
        windowFromLocalDate: windowStart,
        windowToLocalDate: windowEnd,
        truncatedTypes,
        truncatedWindowCounts,
      },
    };
  },
};
