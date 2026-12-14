import { z } from "zod";
import { addLocalDays } from "@/lib/dates";
import { localDateSchema } from "@/lib/schemas/common";
import type { McpScope } from "@/modules/mcp/scopes";
import { analyticsService } from "@/server/services/analytics-service";
import { createDiaryQueryService } from "@/server/diary/query-service";
import {
  buildMeta,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_personal_overview（Phase D / 工具 1）。
 *
 * 数据源：`analyticsService.get`（区间计数）+ `diaryQueryService.getStatus`
 * （日记数据新鲜度，需 read:diary）。默认最近 7 天。
 *
 * 侧信道红线：**未授权领域的键完全不出现**（不是 null/0/空对象——
 * 那也是"这个领域存在"的信息泄露）。`dataLimitations` 写明隐藏了未授权领域。
 */

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

const OVERVIEW_DEFAULT_DAYS = 7;

export const getPersonalOverviewTool: McpToolDefinition = {
  name: "get_personal_overview",
  description:
    "返回指定区间（默认最近 7 天）的个人概览：工作、健身、学习、日记各领域的活动计数与数据新鲜度。" +
    "未授权领域不会出现在输出中。需要 scope：read:overview（各领域字段另需对应领域 scope）。",
  requiredScopes: ["read:overview"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { principal, ctx } = toolCtx;
    const range = resolveMcpRange(input, OVERVIEW_DEFAULT_DAYS, ctx.timeZone, ctx.now);

    const scopes = new Set<McpScope>(principal.scopes);
    const hasWork = scopes.has("read:work");
    const hasFitness = scopes.has("read:fitness");
    const hasLearning = scopes.has("read:learning");
    const hasDiary = scopes.has("read:diary");

    const domains: string[] = [];
    if (hasWork) domains.push("work");
    if (hasFitness) domains.push("fitness");
    if (hasLearning) domains.push("learning");

    // analytics 一次查询（overview 计数与分区裁剪共用）
    const analytics = await analyticsService.get(
      {
        range: "custom",
        fromLocalDate: range.fromLocalDate,
        toLocalDate: addDaysBack(range),
        domain: "all",
      },
      ctx,
      { weekStartsOn: toolCtx.weekStartsOn },
    );

    const dataLimitations: string[] = [];
    const hidden: string[] = [];
    if (!hasWork) hidden.push("work");
    if (!hasFitness) hidden.push("fitness");
    if (!hasLearning) hidden.push("learning");
    if (!hasDiary) hidden.push("diary");
    if (hidden.length > 0) {
      dataLimitations.push(`未授权领域已隐藏：${hidden.join("、")}（无对应只读 scope）`);
    }
    dataLimitations.push(
      "各领域计数为区间事件统计（当前快照类字段除外，标注 current）；不包含任何评分或综合分",
    );

    const domains2: Record<string, unknown> = {};

    if (hasWork) {
      domains2["work"] = {
        activeProjects: analytics.overview.activeProjects,
        completedTasksInRange: analytics.overview.completedTasks,
        overdueTasksCurrent: analytics.overview.overdueTasks,
        openRaidItemsCurrent: analytics.overview.openRaidItems,
        workLogsInRange: analytics.overview.workLogs,
      };
    }
    if (hasFitness) {
      domains2["fitness"] = {
        workoutCount: analytics.overview.workoutCount,
        workoutMinutes: analytics.overview.workoutMinutes,
      };
    }
    if (hasLearning) {
      domains2["learning"] = {
        studySessions: analytics.overview.studySessions,
        studyMinutes: analytics.overview.studyMinutes,
      };
    }
    if (hasDiary) {
      const diary = createDiaryQueryService();
      const status = await diary.getStatus(ctx);
      domains2["diary"] = {
        syncEnabled: status.syncEnabled,
        memoCount: status.memoCount,
        lastSuccessfulFullSyncAt: status.lastSuccessfulFullSyncAt,
        lastIncrementalSyncAt: status.lastIncrementalSyncAt,
        syncStatus: status.syncStatus,
        lastErrorCode: status.lastErrorCode,
      };
      if (!status.syncEnabled) {
        dataLimitations.push("日记同步未启用（MEMOS_SYNC_ENABLED=false），镜像可能不完整");
      }
    }

    const sources = domains.map((domain) => ({
      domain,
      recordType: "existing Personal OS records (aggregated counts)",
      recordIds: [],
      count: 0,
      lastUpdatedAt: analytics.range.generatedAt,
    }));

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations),
        domains: domains2,
      },
      resultCount: domains.length,
    };
  },
};

function addDaysBack(range: { fromLocalDate: string; toLocalDateExclusive: string }): string {
  // analytics 的 toLocalDate 是"含当日"，从 exclusive 回退一天
  return addLocalDays(range.toLocalDateExclusive, -1);
}
