import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import type { McpScope } from "@/modules/mcp/scopes";
import { analyticsService } from "@/server/services/analytics-service";
import {
  buildMeta,
  forbiddenScope,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_cross_domain_analytics（Phase D / 工具 9）。
 *
 * `analyticsService.get(query, ctx, {weekStartsOn})`。审计已确认 domain 参数
 * 只是展示开关、服务永远全量返回 → **适配层按请求的 domains 裁剪输出**；
 * 涉每个领域再验对应 scope（read:work / read:fitness / read:learning）。
 * 不同量纲不得相加（只并列，PRD 红线）。
 */

const MCP_ANALYTICS_DOMAINS = ["work", "fitness", "learning"] as const;
type McpAnalyticsDomain = (typeof MCP_ANALYTICS_DOMAINS)[number];

const DOMAIN_TO_SCOPE: Record<McpAnalyticsDomain, McpScope> = {
  work: "read:work",
  fitness: "read:fitness",
  learning: "read:learning",
};

const inputSchema = z
  .object({
    domains: z
      .array(z.enum(MCP_ANALYTICS_DOMAINS))
      .min(1, "至少选择一个领域")
      .transform((value) => [...new Set(value)])
      .optional(),
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

export const getCrossDomainAnalyticsTool: McpToolDefinition = {
  name: "get_cross_domain_analytics",
  description:
    "获取现有统计服务支持的跨领域指标（周分桶的工作日志 / 训练 / 学习序列与分布）。" +
    "domains 选择 work / fitness / learning（默认全部已授权领域）；不同量纲只并列展示，不相加。" +
    "需要 scope：read:analytics 及所选每个领域的对应 scope。",
  requiredScopes: ["read:analytics"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { principal, ctx, weekStartsOn } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const scopes = new Set<McpScope>(principal.scopes);
    const available = MCP_ANALYTICS_DOMAINS.filter((d) => scopes.has(DOMAIN_TO_SCOPE[d]));
    const requested = input.domains ?? available;

    // 执行时二次校验（列表过滤之外的安全边界）
    const unauthorized = requested.filter((d) => !scopes.has(DOMAIN_TO_SCOPE[d]));
    if (unauthorized.length > 0) {
      throw forbiddenScope(
        `缺少领域 scope：${unauthorized.map((d) => DOMAIN_TO_SCOPE[d]).join("、")}`,
      );
    }
    if (requested.length === 0) {
      throw forbiddenScope("没有任何已授权的分析领域（需要 work / fitness / learning 至少其一）");
    }

    const analytics = await analyticsService.get(
      {
        range: "custom",
        fromLocalDate: range.fromLocalDate,
        toLocalDate: addDaysBack(range),
        domain: "all",
      },
      ctx,
      { weekStartsOn },
    );

    // 裁剪：未请求 / 未授权的分区不出现（连键都不给）
    const sections: Record<string, unknown> = {};
    if (requested.includes("work")) {
      sections["work"] = {
        projectStatus: analytics.work.projectStatus,
        taskStatus: analytics.work.taskStatus,
        taskCreatedWeekly: analytics.work.taskCreatedWeekly,
        taskCompletedWeekly: analytics.work.taskCompletedWeekly,
        milestones: analytics.work.milestones,
        raidByType: analytics.work.raidByType,
        raidByStatus: analytics.work.raidByStatus,
        raidOpenBySeverity: analytics.work.raidOpenBySeverity,
        raidAging: analytics.work.raidAging,
      };
    }
    if (requested.includes("fitness")) {
      sections["fitness"] = {
        weekly: analytics.fitness.weekly,
        byType: analytics.fitness.byType,
        bodyMetrics: analytics.fitness.bodyMetrics,
        volume: analytics.fitness.volume,
      };
    }
    if (requested.includes("learning")) {
      sections["learning"] = {
        weekly: analytics.learning.weekly,
        byGoal: analytics.learning.byGoal,
        goalStatus: analytics.learning.goalStatus,
        goalTotals: analytics.learning.goalTotals,
      };
    }
    // cross.weekly 是三领域并列的周序列：按授权裁剪字段
    const crossWeekly = analytics.cross.weekly.map((week) => ({
      weekStartLocalDate: week.weekStartLocalDate,
      startLocalDate: week.startLocalDate,
      endLocalDate: week.endLocalDate,
      ...(requested.includes("work") ? { workLogs: week.workLogs } : {}),
      ...(requested.includes("fitness")
        ? { workouts: week.workouts, workoutMinutes: week.workoutMinutes }
        : {}),
      ...(requested.includes("learning")
        ? { studySessions: week.studySessions, studyMinutes: week.studyMinutes }
        : {}),
    }));

    const dataLimitations = [
      "周分桶按 owner 周起始日；区间事件按 [from, to) 半开区间统计，当前快照类字段标注 current",
      "训练次数与学习记录次数等不同量纲只并列展示，不可相加为“总努力值”",
      "工作日志无时长参与（logMinutes 不存在），只有条数",
    ];

    const sources = requested.map((domain) => ({
      domain,
      recordType: "analytics aggregates (counts/minutes by week)",
      recordIds: [],
      count: crossWeekly.length,
      lastUpdatedAt: analytics.range.generatedAt,
    }));

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations),
        requestedDomains: requested,
        sections,
        crossWeekly,
      },
      resultCount: crossWeekly.length,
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
