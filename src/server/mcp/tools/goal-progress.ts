import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { learningGoalService } from "@/server/services/learning-goal-service";
import { studySessionService } from "@/server/services/study-session-service";
import {
  buildMeta,
  mcpTimeZoneField,
  notFound,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_goal_progress（Phase D / 工具 7）。
 *
 * D3 裁定：**仅 learning**（工作域暂无目标模型，不造跨领域虚拟目标）。
 * 返回目标名称、状态、周期、累计进展、区间内会话与分钟、关联来源 ID。
 */

const inputSchema = z
  .object({
    goalId: z
      .string()
      .trim()
      .regex(/^c[a-z0-9]{24}$/, "goalId 必须是学习目标 ID")
      .optional(),
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

const GOAL_LIMIT = 20;

export const getGoalProgressTool: McpToolDefinition = {
  name: "get_goal_progress",
  description:
    "返回学习目标的进度：状态、周期、全历史累计分钟与记录数、指定区间内的会话与时长。" +
    "可传 goalId 只看单个目标。工作域暂无目标模型，本工具仅覆盖学习目标（不造虚拟目标）。" +
    "需要 scope：read:learning。",
  requiredScopes: ["read:learning"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const goals = await learningGoalService.list({ page: 1, pageSize: 100 }, ctx);
    const targets = input.goalId
      ? goals.items.filter((g) => g.id === input.goalId)
      : goals.items;

    if (input.goalId !== undefined && targets.length === 0) {
      throw notFound("学习目标不存在");
    }

    // 区间内每目标的会话/分钟（goalId 过滤）
    const sessions = await studySessionService.list(
      {
        page: 1,
        pageSize: 100,
        fromLocalDate: range.fromLocalDate,
        toLocalDate: addDaysBack(range),
      },
      ctx,
    );

    const byGoal = new Map<string, { sessions: number; minutes: number }>();
    for (const s of sessions.items) {
      if (s.goalId === null) continue;
      const entry = byGoal.get(s.goalId) ?? { sessions: 0, minutes: 0 };
      entry.sessions += 1;
      entry.minutes += s.durationMinutes;
      byGoal.set(s.goalId, entry);
    }

    const dataLimitations = [
      "工作域暂无目标模型，本工具仅覆盖学习目标（LearningGoal）",
      "累计分钟为全历史统计；进度无百分比（没有目标总时长字段，不推算）",
    ];

    const goalsOut = targets.slice(0, GOAL_LIMIT).map((g) => {
      const rangeStats = byGoal.get(g.id) ?? { sessions: 0, minutes: 0 };
      return {
        id: g.id,
        title: g.title,
        subject: g.subject,
        status: g.status,
        startLocalDate: g.startLocalDate,
        targetLocalDate: g.targetLocalDate,
        totalMinutesAllTime: g.totalMinutes,
        studyCountAllTime: g.studyCount,
        rangeSessions: rangeStats.sessions,
        rangeMinutes: rangeStats.minutes,
      };
    });

    return {
      structuredContent: {
        ...buildMeta(
          range,
          [
            {
              domain: "learning",
              recordType: "learning goals (current snapshot)",
              recordIds: goalsOut.map((g) => g.id),
              count: goalsOut.length,
              lastUpdatedAt: goals.items[0]?.updatedAt ?? null,
            },
            {
              domain: "learning",
              recordType: "study sessions (range events, by goal)",
              recordIds: sessions.items.slice(0, 20).map((s) => s.id),
              count: sessions.meta.total,
              lastUpdatedAt: sessions.items[0]?.updatedAt ?? null,
            },
          ],
          dataLimitations,
        ),
        goals: goalsOut,
      },
      resultCount: goalsOut.length,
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
