import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { BODY_METRIC_TYPES } from "@/modules/fitness/schemas";
import { workoutService } from "@/server/services/workout-service";
import { bodyMetricService } from "@/server/services/body-metric-service";
import {
  buildMeta,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_fitness_summary（Phase D / 工具 3）。
 *
 * `workoutService.list`（区间训练）+ `bodyMetricService.trend`（指标序列）。
 * 体重 / 体脂等注明测量日期与单位；不含 Apple Health / HealthKit 数据。
 */

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

const METRIC_TYPES: ReadonlyArray<(typeof BODY_METRIC_TYPES)[number]> = [
  ...BODY_METRIC_TYPES,
];

const TREND_SAMPLE_LIMIT = 30;

export const getFitnessSummaryTool: McpToolDefinition = {
  name: "get_fitness_summary",
  description:
    "汇总指定区间（默认最近 30 天）的健身数据：训练次数、类型分布、总时长（仅已填写时长的记录）、" +
    "身体指标趋势。数据只覆盖 Personal OS 已有记录，不含 Apple Health / HealthKit。需要 scope：read:fitness。",
  requiredScopes: ["read:fitness"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const toInclusive = addDaysBack(range);
    const workouts = await workoutService.list(
      {
        page: 1,
        pageSize: 100,
        fromLocalDate: range.fromLocalDate,
        toLocalDate: toInclusive,
      },
      ctx,
    );

    const sessions = workouts.items;
    const withDuration = sessions.filter((s) => s.durationMinutes !== null);
    const totalMinutes = withDuration.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0);

    const warnings: string[] = [];
    if (sessions.length > 0 && withDuration.length < sessions.length) {
      warnings.push(
        `${sessions.length} 次训练中 ${withDuration.length} 次填写了时长；总时长只覆盖这部分`,
      );
    }

    // 身体指标趋势（每类取尾部样本）
    const bodyTrends: Record<string, unknown>[] = [];
    for (const metricType of METRIC_TYPES) {
      const points = await bodyMetricService.trend(metricType, ctx);
      if (points.length === 0) {
        continue;
      }
      const recent = points.slice(-TREND_SAMPLE_LIMIT);
      // 单位：trend DTO 不含 unit，从区间内的 list 查询补（WEIGHT/BODY_FAT 等固定 kg/%）
      const listPage = await bodyMetricService.list(
        { page: 1, pageSize: 100, metricType, fromLocalDate: range.fromLocalDate },
        ctx,
      );
      const unitOf = listPage.items.find((m) => m.metricType === metricType)?.unit ?? null;
      bodyTrends.push({
        metricType,
        unit: unitOf,
        pointCountInRange: recent.length,
        first: recent[0] ?? null,
        last: recent[recent.length - 1] ?? null,
        recentPoints: recent,
      });
    }

    const typeCounts = new Map<string, number>();
    for (const s of sessions) {
      typeCounts.set(s.workoutType, (typeCounts.get(s.workoutType) ?? 0) + 1);
    }

    const dataLimitations = [
      "不含 Apple Health / HealthKit 数据（步数、心率、活动能量等均无来源）",
      "训练时长仅来自显式填写的 durationMinutes；不提供任何医疗诊断",
      "身体指标 trend 为全历史序列的尾部样本（每类最多 30 点），非仅区间内",
    ];

    const sources = [
      {
        domain: "fitness",
        recordType: "workout sessions (range events)",
        recordIds: sessions.slice(0, 20).map((s) => s.id),
        count: workouts.meta.total,
        lastUpdatedAt: sessions[0]?.updatedAt ?? null,
      },
      {
        domain: "fitness",
        recordType: "body metrics (trend series)",
        recordIds: [],
        count: bodyTrends.length,
        lastUpdatedAt: null,
      },
    ];

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations, warnings),
        summary: {
          workoutCount: workouts.meta.total,
          workoutMinutesWithDuration: totalMinutes,
          workoutTypeDistribution: [...typeCounts.entries()].map(([type, count]) => ({
            type,
            count,
          })),
          bodyMetricTypesTracked: bodyTrends.map((t) => t["metricType"]),
        },
        bodyMetrics: bodyTrends,
      },
      resultCount: workouts.meta.total,
    };
  },
};

function addDaysBack(range: { toLocalDateExclusive: string }): string {
  const [y, m, d] = range.toLocalDateExclusive.split("-").map(Number);
  const ms = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) - 86_400_000;
  const date = new Date(ms);
  const yyyy = String(date.getUTCFullYear()).padStart(4, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
