import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { learningGoalService } from "@/server/services/learning-goal-service";
import { studySessionService } from "@/server/services/study-session-service";
import {
  buildMeta,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_learning_summary（Phase D / 工具 4）。
 *
 * `learningGoalService.list` + `studySessionService.list`。
 * `StudySession.durationMinutes` 必填 → 学习分钟可真实求和（区别于 work / fitness）。
 */

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

const GOAL_SAMPLE_LIMIT = 20;
const RECENT_SESSIONS_LIMIT = 20;

export const getLearningSummaryTool: McpToolDefinition = {
  name: "get_learning_summary",
  description:
    "汇总指定区间（默认最近 30 天）的学习数据：学习目标（含每目标累计分钟）、学习记录次数与总时长、" +
    "最近活动。学习时长来自必填的 durationMinutes 字段，可真实求和。需要 scope：read:learning。",
  requiredScopes: ["read:learning"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const [goals, sessions] = await Promise.all([
      learningGoalService.list({ page: 1, pageSize: 100 }, ctx),
      studySessionService.list(
        {
          page: 1,
          pageSize: 100,
          fromLocalDate: range.fromLocalDate,
          toLocalDate: addDaysBack(range),
        },
        ctx,
      ),
    ]);

    const sessionItems = sessions.items;
    const totalMinutes = sessionItems.reduce((sum, s) => sum + s.durationMinutes, 0);

    const dataLimitations = [
      "学习时长来自学习记录必填的 durationMinutes 字段，可真实求和",
      "目标累计分钟为全历史统计（非仅区间内）；目标状态为当前快照",
    ];

    const sources = [
      {
        domain: "learning",
        recordType: "learning goals (current snapshot)",
        recordIds: goals.items.slice(0, GOAL_SAMPLE_LIMIT).map((g) => g.id),
        count: goals.meta.total,
        lastUpdatedAt: goals.items[0]?.updatedAt ?? null,
      },
      {
        domain: "learning",
        recordType: "study sessions (range events)",
        recordIds: sessionItems.slice(0, RECENT_SESSIONS_LIMIT).map((s) => s.id),
        count: sessions.meta.total,
        lastUpdatedAt: sessionItems[0]?.updatedAt ?? null,
      },
    ];

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations),
        summary: {
          goalsTotal: goals.meta.total,
          goalsInProgress: goals.items.filter((g) => g.status === "IN_PROGRESS").length,
          studySessionsInRange: sessions.meta.total,
          studyMinutesInRange: totalMinutes,
        },
        goals: goals.items.slice(0, GOAL_SAMPLE_LIMIT).map((g) => ({
          id: g.id,
          title: g.title,
          subject: g.subject,
          status: g.status,
          targetAt: g.targetAt,
          totalMinutes: g.totalMinutes,
        })),
        recentSessions: sessionItems.slice(0, RECENT_SESSIONS_LIMIT).map((s) => ({
          id: s.id,
          goalId: s.goalId,
          goalTitle: s.goalTitle,
          occurredLocalDate: s.occurredLocalDate,
          durationMinutes: s.durationMinutes,
        })),
      },
      resultCount: sessions.meta.total,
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
