import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { dailyReviewService } from "@/server/services/daily-review-service";
import { weeklyReviewService } from "@/server/services/weekly-review-service";
import {
  buildMeta,
  cursorMatches,
  decodeMcpCursor,
  encodeMcpCursor,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";

/**
 * get_review_history（Phase D / 工具 8）。
 *
 * 新补的 `dailyReviewService.list` / `weeklyReviewService.list`（D5 裁定）。
 * `includeContent` 默认 false；true 时正文限 2,000 字符/条。
 * `aiDraft` 与 `finalText` 分离返回（区分用户内容与 AI 草稿）。
 */

const CONTENT_MAX = 2_000;

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
    kind: z.enum(["daily", "weekly", "both"]).default("both"),
    includeContent: z.boolean().default(false),
    limit: z.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const getReviewHistoryTool: McpToolDefinition = {
  name: "get_review_history",
  description:
    "返回已保存的日 / 周复盘记录（kind 可选 daily / weekly / both）。includeContent 默认 false，" +
    "设为 true 时返回正文（每条最多 2,000 字符）并区分用户原文与 AI 草稿。需要 scope：read:reviews。",
  requiredScopes: ["read:reviews"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);
    const toInclusive = addDaysBack(range);

    const filters = {
      kind: input.kind,
      includeContent: input.includeContent,
      from: range.fromLocalDate,
      to: toInclusive,
      limit: input.limit,
    };

    // D7 cursor：{page, filters}
    const cursorPayload = decodeMcpCursor(input.cursor);
    const warnings: string[] = [];
    let page = 1;
    if (cursorPayload !== null && cursorMatches(cursorPayload, filters)) {
      page = cursorPayload.page;
    } else if (cursorPayload !== null) {
      warnings.push("cursor 与本次过滤条件不一致，已回退到第一页");
    }

    const wantDaily = input.kind === "daily" || input.kind === "both";
    const wantWeekly = input.kind === "weekly" || input.kind === "both";

    // kind=both 时各自取 limit 条再合并（页码语义按各列表独立推进）
    const [daily, weekly] = await Promise.all([
      wantDaily
        ? dailyReviewService.list(
            { from: range.fromLocalDate, to: toInclusive, page, pageSize: input.limit },
            ctx,
          )
        : null,
      wantWeekly
        ? weeklyReviewService.list(
            { from: range.fromLocalDate, to: toInclusive, page, pageSize: input.limit },
            ctx,
          )
        : null,
    ]);

    const clip = (text: string | null): string | null => {
      if (text === null) return null;
      return text.length <= CONTENT_MAX ? text : `${text.slice(0, CONTENT_MAX)}…`;
    };

    const dailyItems = daily
      ? daily.items.map((r) => ({
          id: r.id,
          kind: "daily" as const,
          localDate: r.localDate,
          timezone: r.timezone,
          ...(input.includeContent
            ? {
                highlights: clip(r.highlights),
                unfinished: clip(r.unfinished),
                reasons: clip(r.reasons),
                personalNote: clip(r.personalNote),
                aiDraft: clip(r.aiDraft),
                finalText: clip(r.finalText),
              }
            : {}),
          updatedAt: r.updatedAt,
        }))
      : [];
    const weeklyItems = weekly
      ? weekly.items.map((r) => ({
          id: r.id,
          kind: "weekly" as const,
          weekStartLocalDate: r.weekStartLocalDate,
          weekEndLocalDate: r.weekEndLocalDate,
          ...(input.includeContent
            ? { aiDraft: clip(r.aiDraft), finalText: clip(r.finalText) }
            : {}),
          updatedAt: r.updatedAt,
        }))
      : [];

    const dailyHasMore = daily !== null && page < daily.meta.totalPages;
    const weeklyHasMore = weekly !== null && page < weekly.meta.totalPages;
    const hasMore = dailyHasMore || weeklyHasMore;
    const nextCursor = hasMore ? encodeMcpCursor({ page: page + 1, filters }) : null;

    const dataLimitations = [
      "仅返回已保存复盘；未保存的日期 / 周不出现",
      input.includeContent
        ? `正文每条最多 ${CONTENT_MAX} 字符（超出截断）；aiDraft 与 finalText 分离（AI 草稿与用户原文）`
        : "includeContent=false：不返回正文，只有元数据（更新时间 / 日期）",
    ];

    const sources: Parameters<typeof buildMeta>[1] = [];
    if (daily !== null) {
      sources.push({
        domain: "reviews",
        recordType: "daily reviews",
        recordIds: dailyItems.map((r) => r.id),
        count: daily.meta.total,
        lastUpdatedAt: daily.items[0]?.updatedAt ?? null,
      });
    }
    if (weekly !== null) {
      sources.push({
        domain: "reviews",
        recordType: "weekly reviews",
        recordIds: weeklyItems.map((r) => r.id),
        count: weekly.meta.total,
        lastUpdatedAt: weekly.items[0]?.updatedAt ?? null,
      });
    }

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations, warnings),
        reviews: [...dailyItems, ...weeklyItems],
        hasMore,
        nextCursor,
      },
      resultCount: dailyItems.length + weeklyItems.length,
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
