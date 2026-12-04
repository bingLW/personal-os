import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { pageOffset, type PageMeta } from "@/lib/pagination";
import type { ServiceContext } from "@/server/services/context";
import type { FitnessDb } from "./workout-repository";

/**
 * BodyMetric 数据访问层（phase2-design.md §3.1 / T25）。
 *
 * - 列表按 `measuredAt desc, id asc`；趋势按 `measuredAt asc, id asc`（给 SVG 折线用）。
 * - `measuredAt` 由服务层用 owner 时区换算出 UTC 时刻后传入。
 */
const BODY_METRIC_SELECT = {
  id: true,
  metricType: true,
  value: true,
  unit: true,
  measuredAt: true,
  method: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.BodyMetricSelect;

export type BodyMetricRow = Prisma.BodyMetricGetPayload<{ select: typeof BODY_METRIC_SELECT }>;

export type BodyMetricWriteData = {
  metricType: string;
  value: number;
  unit: string;
  measuredAt: Date;
  method: string | null;
  notes: string | null;
};

export const bodyMetricRepository = {
  async findPage(
    where: Prisma.BodyMetricWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<{ items: BodyMetricRow[]; meta: PageMeta }> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.bodyMetric.findMany({
        where,
        select: BODY_METRIC_SELECT,
        orderBy: [{ measuredAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.bodyMetric.count({ where }),
    ]);
    return {
      items: rows,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  },

  async findById(id: string, db: FitnessDb): Promise<BodyMetricRow | null> {
    return db.bodyMetric.findUnique({ where: { id }, select: BODY_METRIC_SELECT });
  },

  async create(data: BodyMetricWriteData, db: FitnessDb): Promise<BodyMetricRow> {
    return db.bodyMetric.create({
      data: {
        metricType: data.metricType,
        value: data.value,
        unit: data.unit,
        measuredAt: data.measuredAt,
        method: data.method,
        notes: data.notes,
      },
      select: BODY_METRIC_SELECT,
    });
  },

  async delete(id: string, db: FitnessDb): Promise<{ id: string }> {
    return db.bodyMetric.delete({ where: { id }, select: { id: true } });
  },

  /** 趋势：某指标全部数据点，按 `measuredAt` 升序。 */
  async findTrend(metricType: string, ctx: ServiceContext) {
    return ctx.prisma.bodyMetric.findMany({
      where: { metricType },
      select: { measuredAt: true, value: true },
      orderBy: [{ measuredAt: "asc" }, { id: "asc" }],
    });
  },
};
