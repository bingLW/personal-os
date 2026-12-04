import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { localDayRange } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import {
  toBodyMetricDto,
  toBodyMetricTrendPoint,
  type BodyMetricDto,
  type BodyMetricTrendPointDto,
} from "@/modules/fitness/dto";
import type {
  BodyMetricType,
  CreateBodyMetricInput,
  ListBodyMetricsQuery,
} from "@/modules/fitness/schemas";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";
import { bodyMetricRepository } from "@/server/repositories/body-metric-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * BodyMetric 身体指标服务（phase2-design.md §3.1 / T25）。
 *
 * - 日期只收 `YYYY-MM-DD`，用 `endOfLocalDayUtc` 落到当日末刻（owner 时区）；
 * - 列表支持 `metricType` + 日期区间（半开区间）筛选；
 * - `trend` 返回按 `measuredAt` 升序的 `[{ localDate, value }]`，给原生 SVG 折线用。
 */
export type {
  BodyMetricDto,
  BodyMetricTrendPointDto,
  BodyMetricType,
  CreateBodyMetricInput,
  ListBodyMetricsQuery,
};

export const bodyMetricService = {
  async create(
    input: CreateBodyMetricInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<BodyMetricDto> {
    const created = await bodyMetricRepository.create(
      {
        metricType: input.metricType,
        value: input.value,
        unit: input.unit,
        measuredAt: endOfLocalDayUtc(input.measuredLocalDate, ctx.timeZone),
        method: input.method ?? null,
        notes: input.notes ?? null,
      },
      ctx.prisma,
    );
    return toBodyMetricDto(created, ctx.timeZone);
  },

  /** 列表：指标类型 + 日期区间筛选 + 分页（按 measuredAt 倒序）。 */
  async list(
    query: ListBodyMetricsQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<BodyMetricDto>> {
    const conditions: Prisma.BodyMetricWhereInput[] = [];
    if (query.metricType !== undefined) {
      conditions.push({ metricType: query.metricType });
    }

    if (query.fromLocalDate !== undefined || query.toLocalDate !== undefined) {
      const range: { measuredAt?: { gte?: Date; lt?: Date } } = {};
      if (query.fromLocalDate !== undefined) {
        range.measuredAt = {
          ...range.measuredAt,
          gte: localDayRange(query.fromLocalDate, ctx.timeZone).startUtc,
        };
      }
      if (query.toLocalDate !== undefined) {
        range.measuredAt = {
          ...range.measuredAt,
          lt: localDayRange(query.toLocalDate, ctx.timeZone).endUtcExclusive,
        };
      }
      conditions.push(range);
    }

    const page = await bodyMetricRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((row) => toBodyMetricDto(row, ctx.timeZone)),
      meta: page.meta,
    };
  },

  /** 硬删除一条指标；不存在 → 404。 */
  async remove(
    id: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ id: string }> {
    const current = await bodyMetricRepository.findById(id, ctx.prisma);
    if (current === null) {
      throw AppError.notFound("身体指标不存在");
    }
    await bodyMetricRepository.delete(id, ctx.prisma);
    return { id };
  },

  /** 趋势：某指标全部数据点，按 `measuredAt` 升序返回 `[{ localDate, value }]`。 */
  async trend(
    metricType: BodyMetricType,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<BodyMetricTrendPointDto[]> {
    const rows = await bodyMetricRepository.findTrend(metricType, ctx);
    return rows.map((row) => toBodyMetricTrendPoint(row, ctx.timeZone));
  },
};
