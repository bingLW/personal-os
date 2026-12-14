import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import type { McpScope } from "@/modules/mcp/scopes";
import { TIMELINE_TYPES, type TimelineType } from "@/modules/timeline/schemas";
import { timelineService } from "@/server/services/timeline-service";
import {
  buildMeta,
  cursorMatches,
  decodeMcpCursor,
  encodeMcpCursor,
  forbiddenScope,
  mcpTimeZoneField,
  resolveMcpRange,
  TIMELINE_MAX_RANGE_DAYS,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_personal_timeline（Phase D / 工具 10）。
 *
 * `timelineService.list`。D4 裁定：区间上限 92 天（沿用领域规则，超限
 * RANGE_TOO_LARGE）。types → 领域 scope 映射（执行时逐个验），
 * 只返回授权类型。
 */

const TYPE_TO_SCOPE: Record<TimelineType, McpScope> = {
  TASK: "read:work",
  MILESTONE: "read:work",
  WORK_LOG: "read:work",
  WORKOUT: "read:fitness",
  STUDY: "read:learning",
  CAPTURE: "read:overview",
};

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
    types: z
      .array(z.enum(TIMELINE_TYPES))
      .min(1, "至少选择一种时间线类型")
      .transform((value) => [...new Set(value)])
      .optional(),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const getPersonalTimelineTool: McpToolDefinition = {
  name: "get_personal_timeline",
  description:
    "返回指定区间的个人活动时间线（默认最近 14 天，时间倒序）。types 可选 TASK / MILESTONE / " +
    "WORK_LOG / WORKOUT / STUDY / CAPTURE，默认全部已授权类型。时间线单次最多 92 天。" +
    "需要 scope：read:timeline 及所选类型对应的领域 scope（work / fitness / learning / overview）。",
  requiredScopes: ["read:timeline"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { principal, ctx } = toolCtx;
    // D4：92 天上限（领域自己的规则，不为 MCP 放宽）
    const range = resolveMcpRange(
      input,
      14,
      ctx.timeZone,
      ctx.now,
      TIMELINE_MAX_RANGE_DAYS,
    );
    const toInclusive = addDaysBack(range);

    const scopes = new Set<McpScope>(principal.scopes);
    const allAuthorized = TIMELINE_TYPES.filter((t) => scopes.has(TYPE_TO_SCOPE[t]));
    const requestedTypes = input.types ?? allAuthorized;

    // 执行时逐类型校验
    const unauthorized = requestedTypes.filter((t) => !scopes.has(TYPE_TO_SCOPE[t]));
    if (unauthorized.length > 0) {
      const missing = [...new Set(unauthorized.map((t) => TYPE_TO_SCOPE[t]))];
      throw forbiddenScope(`缺少领域 scope：${missing.join("、")}`);
    }
    if (requestedTypes.length === 0) {
      throw forbiddenScope("没有任何已授权的时间线类型");
    }

    const filters = {
      types: requestedTypes,
      from: range.fromLocalDate,
      to: toInclusive,
    };

    // D7 cursor：{page, filters}；解码失败当第一页 + warning
    const cursorPayload = decodeMcpCursor(input.cursor);
    const warnings: string[] = [];
    let page = 1;
    if (cursorPayload !== null && cursorMatches(cursorPayload, filters)) {
      page = cursorPayload.page;
    } else if (cursorPayload !== null) {
      warnings.push("cursor 与本次过滤条件不一致，已回退到第一页");
    }

    // timeline 的 pageSize 是"天数"；MCP limit 语义映射为 pageSize（上限 31）
    const result = await timelineService.list(
      {
        fromLocalDate: range.fromLocalDate,
        toLocalDate: toInclusive,
        types: requestedTypes,
        page,
        pageSize: 14,
      },
      ctx,
    );

    const events = result.days.flatMap((day) =>
      day.items.map((item) => ({
        localDate: day.localDate,
        type: item.type,
        id: item.id,
        title: item.title,
        subtitle: item.subtitle,
        occurredAt: item.occurredAt,
      })),
    );

    const hasMore = page < result.meta.totalPages;
    const nextCursor = hasMore ? encodeMcpCursor({ page: page + 1, filters }) : null;

    const dataLimitations = [
      "时间线单次最多 92 天（沿用领域规则）；单类最多 200 条/页窗口",
      "时间线是实时聚合的展示索引，不是业务事实的唯一来源",
    ];

    const sources: Parameters<typeof buildMeta>[1] = [
      {
        domain: "timeline",
        recordType: `activity events (${requestedTypes.join("/")})`,
        recordIds: [],
        count: events.length,
        lastUpdatedAt: null,
      },
    ];

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations, warnings),
        events,
        truncatedTypes: result.meta.truncatedTypes,
        hasMore,
        nextCursor,
        page,
        totalPages: result.meta.totalPages,
      },
      resultCount: events.length,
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
