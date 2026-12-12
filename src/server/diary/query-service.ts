import "server-only";
import { addLocalDays, toLocalDate } from "@/lib/dates";
import type {
  DiaryAnalyticsDto,
  DiaryAttachmentDto,
  DiaryEntriesPageDto,
  DiaryEntryDetailDto,
  DiaryEntryDto,
  DiaryStatusDto,
} from "@/modules/diary/dto";
import {
  countTagOccurrences,
  domainFromTags,
  entrySummary,
  matchesTag,
  parseTagsJson,
} from "@/modules/diary/rules/tags";
import {
  decodeDiaryCursor,
  encodeDiaryCursor,
  type DiaryAnalyticsQuery,
  type DiaryEntriesQuery,
} from "@/modules/diary/schemas";
import type { ServiceContext } from "@/server/services/context";
import { diaryAiConfigFromEnv } from "./ai-config";
import { memosConfigFromEnv, memosMemoWebUrl, type MemosConfig } from "./memos-config";

/**
 * 日记查询与确定性统计。
 *
 * 统计只来自本地镜像的明确字段：标签、日期、可见记录。不做 AI 推断、
 * 不给情绪/生产力/自律评分。区间内无记录时明确返回 0，不补造数据。
 */

const SYNC_STATE_ID = "memos";
const MAX_SCAN_ROWS = 20_000;

type QueryDeps = { config?: MemosConfig };

type EntryRow = {
  id: string;
  memosName: string;
  localDate: string;
  content: string;
  tagsJson: string;
  attachmentsJson: string | null;
  createTime: Date;
  updateTime: Date;
  displayTime: Date | null;
  contentHash: string;
};

function parseAttachments(raw: string | null): DiaryAttachmentDto[] {
  if (raw === null || raw.trim() === "") {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  const result: DiaryAttachmentDto[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const object = item as Record<string, unknown>;
    if (typeof object.name !== "string" || object.name === "") {
      continue;
    }
    result.push({
      name: object.name,
      type: typeof object.type === "string" ? object.type : null,
      size: typeof object.size === "number" && Number.isFinite(object.size) ? object.size : null,
    });
  }
  return result;
}

function toEntryDto(row: EntryRow): DiaryEntryDto {
  return {
    id: row.id,
    memosName: row.memosName,
    localDate: row.localDate,
    summary: entrySummary(row.content),
    tags: parseTagsJson(row.tagsJson),
    attachmentCount: parseAttachments(row.attachmentsJson).length,
    createTime: row.createTime.toISOString(),
    updateTime: row.updateTime.toISOString(),
    displayTime: row.displayTime?.toISOString() ?? null,
    contentHash: row.contentHash,
  };
}

function defaultAnalyticsRange(
  query: DiaryAnalyticsQuery,
  today: string,
): { from: string; to: string } {
  if (query.from !== undefined && query.to !== undefined) {
    return { from: query.from, to: query.to };
  }
  if (query.from !== undefined) {
    return { from: query.from, to: query.from > today ? query.from : today };
  }
  if (query.to !== undefined) {
    return { from: addLocalDays(query.to, -89), to: query.to };
  }
  return { from: addLocalDays(today, -89), to: today };
}

export function createDiaryQueryService(deps: QueryDeps = {}) {
  const config = deps.config ?? memosConfigFromEnv();

  return {
    config,

    async getStatus(ctx: ServiceContext): Promise<DiaryStatusDto> {
      const [memoCount, deletedCount, pendingWebhookEvents, state] = await Promise.all([
        ctx.prisma.diaryMemoMirror.count({ where: { deletedAt: null } }),
        ctx.prisma.diaryMemoMirror.count({ where: { deletedAt: { not: null } } }),
        ctx.prisma.diaryWebhookEvent.count({ where: { status: { in: ["PENDING", "FAILED"] } } }),
        ctx.prisma.diarySyncState.findUnique({ where: { id: SYNC_STATE_ID } }),
      ]);
      const ai = diaryAiConfigFromEnv();
      return {
        syncEnabled: config.syncEnabled,
        configured: config.configured,
        connected: config.configured,
        aiEnabled: ai.enabled,
        baseUrlHost: config.host,
        apiBasePath: config.apiBasePath,
        lastIncrementalSyncAt: state?.lastIncrementalSyncAt?.toISOString() ?? null,
        lastFullSyncAt: state?.lastFullSyncAt?.toISOString() ?? null,
        lastSuccessfulFullSyncAt: state?.lastSuccessfulFullSyncAt?.toISOString() ?? null,
        memoCount,
        deletedCount,
        pendingWebhookEvents,
        lastErrorCode: state?.lastErrorCode ?? null,
        syncStatus: state?.syncStatus ?? "IDLE",
      };
    },

    async listEntries(query: DiaryEntriesQuery, ctx: ServiceContext): Promise<DiaryEntriesPageDto> {
      const rows = await ctx.prisma.diaryMemoMirror.findMany({
        where: {
          deletedAt: null,
          ...(query.from === undefined && query.to === undefined
            ? {}
            : {
                localDate: {
                  ...(query.from === undefined ? {} : { gte: query.from }),
                  ...(query.to === undefined ? {} : { lte: query.to }),
                },
              }),
        },
        select: {
          id: true,
          memosName: true,
          localDate: true,
          content: true,
          tagsJson: true,
          attachmentsJson: true,
          createTime: true,
          updateTime: true,
          displayTime: true,
          contentHash: true,
        },
        orderBy: [{ localDate: "desc" }, { createTime: "desc" }, { id: "desc" }],
        take: MAX_SCAN_ROWS,
      });

      const keyword = query.q?.toLowerCase() ?? "";
      const filtered = rows.filter((row) => {
        const tags = parseTagsJson(row.tagsJson);
        if (query.tag !== undefined && !matchesTag(tags, query.tag)) {
          return false;
        }
        if (keyword !== "" && !row.content.toLowerCase().includes(keyword)) {
          return false;
        }
        return true;
      });

      const offset = decodeDiaryCursor(query.cursor);
      const items = filtered.slice(offset, offset + query.limit).map(toEntryDto);
      const nextOffset = offset + items.length;
      return {
        items,
        nextCursor: nextOffset < filtered.length ? encodeDiaryCursor(nextOffset) : null,
      };
    },

    async getEntry(id: string, ctx: ServiceContext): Promise<DiaryEntryDetailDto | null> {
      const row = await ctx.prisma.diaryMemoMirror.findUnique({
        where: { id },
        select: {
          id: true,
          memosName: true,
          localDate: true,
          content: true,
          tagsJson: true,
          attachmentsJson: true,
          createTime: true,
          updateTime: true,
          displayTime: true,
          contentHash: true,
          visibility: true,
          creatorName: true,
          deletedAt: true,
        },
      });
      if (row === null || row.deletedAt !== null) {
        return null;
      }
      return {
        ...toEntryDto(row),
        content: row.content,
        attachments: parseAttachments(row.attachmentsJson),
        visibility: row.visibility,
        creatorName: row.creatorName,
        deletedAt: null,
        memoWebUrl: memosMemoWebUrl(config, row.memosName),
      };
    },

    async getAnalytics(
      query: DiaryAnalyticsQuery,
      ctx: ServiceContext,
    ): Promise<DiaryAnalyticsDto> {
      const today = toLocalDate(ctx.now, ctx.timeZone);
      const range = defaultAnalyticsRange(query, today);
      const [rows, deletedCount, first, last] = await Promise.all([
        ctx.prisma.diaryMemoMirror.findMany({
          where: { deletedAt: null, localDate: { gte: range.from, lte: range.to } },
          select: { localDate: true, tagsJson: true },
          orderBy: [{ localDate: "asc" }, { id: "asc" }],
          take: MAX_SCAN_ROWS,
        }),
        ctx.prisma.diaryMemoMirror.count({ where: { deletedAt: { not: null } } }),
        ctx.prisma.diaryMemoMirror.findFirst({
          where: { deletedAt: null },
          select: { localDate: true },
          orderBy: { localDate: "asc" },
        }),
        ctx.prisma.diaryMemoMirror.findFirst({
          where: { deletedAt: null },
          select: { localDate: true },
          orderBy: { localDate: "desc" },
        }),
      ]);

      const dayCounts = new Map<string, number>();
      const tagsList: string[][] = [];
      const domainCounts = new Map<string, { key: string; label: string; count: number }>();
      for (const row of rows) {
        dayCounts.set(row.localDate, (dayCounts.get(row.localDate) ?? 0) + 1);
        const tags = parseTagsJson(row.tagsJson);
        tagsList.push(tags);
        const domain = domainFromTags(tags);
        const existing = domainCounts.get(domain.key);
        if (existing === undefined) {
          domainCounts.set(domain.key, { ...domain, count: 1 });
        } else {
          existing.count += 1;
        }
      }

      return {
        from: range.from,
        to: range.to,
        groupBy: query.groupBy,
        totalEntries: rows.length,
        activeDays: dayCounts.size,
        entriesByDay: [...dayCounts.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([localDate, count]) => ({ localDate, count })),
        entriesByTag: countTagOccurrences(tagsList),
        entriesByDomain: [...domainCounts.values()]
          .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
          .map((entry) => ({
            domain: entry.key,
            label: entry.label,
            count: entry.count,
            sourceLabel: "用户标签",
          })),
        firstEntryDate: first?.localDate ?? null,
        lastEntryDate: last?.localDate ?? null,
        deletedCount,
        timeZone: ctx.timeZone,
      };
    },

    async recentWebhookEvents(limit = 20, ctx?: ServiceContext) {
      if (ctx === undefined) {
        return [];
      }
      const rows = await ctx.prisma.diaryWebhookEvent.findMany({
        orderBy: { receivedAt: "desc" },
        take: Math.min(50, Math.max(1, limit)),
        select: {
          webhookId: true,
          activityType: true,
          memosName: true,
          receivedAt: true,
          processedAt: true,
          status: true,
          attemptCount: true,
          lastErrorCode: true,
        },
      });
      return rows.map((row) => ({
        ...row,
        webhookId: row.webhookId.slice(0, 12),
        receivedAt: row.receivedAt.toISOString(),
        processedAt: row.processedAt?.toISOString() ?? null,
      }));
    },
  };
}

export type DiaryQueryService = ReturnType<typeof createDiaryQueryService>;
