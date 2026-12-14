import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import { createDiaryQueryService } from "@/server/diary/query-service";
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
 * search_diary（Phase D / 工具 5）。
 *
 * `diaryQueryService.listEntries`。D6 裁定：入参镜像现有服务真实能力——
 * `query` 2–100 字符（不是 PRD 的 200）、可选**单个** `tag`、
 * 默认 / 上限 20 条（镜像现有服务）、摘要 180 字符沿用。
 * 已知限制（无命中片段）写进 dataLimitations 与 catalog。
 */

const DIARY_LIST_DEFAULT_LIMIT = 20;
const DIARY_LIST_MAX_LIMIT = 20;

const inputSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(2, "关键词至少 2 个字符")
      .max(100, "关键词最多 100 个字符")
      .optional(),
    tag: z.string().trim().min(1).max(50).optional(),
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
    limit: z
      .number()
      .int()
      .min(1)
      .max(DIARY_LIST_MAX_LIMIT, `日记搜索单次最多 ${DIARY_LIST_MAX_LIMIT} 条`)
      .default(DIARY_LIST_DEFAULT_LIMIT),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict()
  .refine((value) => value.query !== undefined || value.tag !== undefined, {
    message: "至少提供 query 或 tag 之一",
    path: ["query"],
  });

export const searchDiaryTool: McpToolDefinition = {
  name: "search_diary",
  description:
    "按关键词 / 标签 / 日期区间搜索已同步的日记镜像（Memos 只读副本）。返回条目摘要（180 字符）与元数据，" +
    "不含全文——需要上下文时用 get_diary_entry 按单条读取。至少提供 query 或 tag 之一。" +
    "需要 scope：read:diary。",
  requiredScopes: ["read:diary"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const filters = {
      query: input.query ?? "",
      tag: input.tag ?? "",
      from: range.fromLocalDate,
      to: addDaysBack(range),
    };

    // D7 cursor：解码失败 / 过滤不一致 → 当第一页 + warning
    const cursorPayload = decodeMcpCursor(input.cursor);
    let diaryCursor: string | undefined;
    const warnings: string[] = [];
    if (cursorPayload !== null && cursorMatches(cursorPayload, filters)) {
      // diary 服务自己的 offset cursor 直接透传
      const raw = cursorPayload.filters["diaryCursor"];
      diaryCursor = typeof raw === "string" ? raw : undefined;
    } else if (cursorPayload !== null) {
      warnings.push("cursor 与本次过滤条件不一致，已回退到第一页");
    }

    const diary = createDiaryQueryService();
    const page = await diary.listEntries(
      {
        q: input.query,
        tag: input.tag,
        from: range.fromLocalDate,
        to: addDaysBack(range),
        limit: input.limit,
        ...(diaryCursor === undefined ? {} : { cursor: diaryCursor }),
      },
      ctx,
    );

    const dataLimitations = [
      "搜索范围仅限已同步的日记镜像；Memos 原文可能在同步窗口外被修改或删除",
      "返回条目为 180 字符固定头部摘要，不是命中片段（当前服务不支持命中定位）",
      "关键词匹配为大小写不敏感的包含匹配，不支持语义检索",
    ];
    if (!diary.config.syncEnabled) {
      dataLimitations.push("日记同步未启用（MEMOS_SYNC_ENABLED=false），镜像可能为空或过期");
    }

    const nextCursor =
      page.nextCursor === null
        ? null
        : encodeMcpCursor({ page: 2, filters: { ...filters, diaryCursor: page.nextCursor } });

    return {
      structuredContent: {
        ...buildMeta(
          range,
          [
            {
              domain: "diary",
              recordType: "diary mirror entries (search results)",
              recordIds: page.items.map((item) => item.id),
              count: page.items.length,
              lastUpdatedAt: page.items[0]?.updateTime ?? null,
            },
          ],
          dataLimitations,
          warnings,
        ),
        entries: page.items,
        hasMore: page.nextCursor !== null,
        nextCursor,
      },
      resultCount: page.items.length,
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
