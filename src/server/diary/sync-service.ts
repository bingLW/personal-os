import "server-only";
import { randomUUID } from "node:crypto";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { toLocalDate } from "@/lib/dates";
import type { DiarySyncResultDto } from "@/modules/diary/dto";
import type { MemosMemoDto } from "@/modules/diary/memos-dto";
import { computeDiaryContentHash } from "@/modules/diary/rules/hash";
import type { ServiceContext } from "@/server/services/context";
import { memosConfigFromEnv, type MemosConfig } from "./memos-config";
import {
  createMemosClient,
  defaultTopLevelFilter,
  type MemosClient,
} from "./memos-client";
import {
  classifyWebhookActivity,
  type WebhookAction,
} from "./webhook";

/**
 * 日记同步服务。
 *
 * 可靠性约定：
 * - 只有完整扫描全部成功才做缺失对账 tombstone；
 * - `updateTime` 较旧的响应不能覆盖较新数据；
 * - 全量同步用数据库 lease 防止并发；
 * - 计数与错误码可审计，但不写日记正文。
 */

const SYNC_STATE_ID = "memos";
const LOCK_TTL_MS = 5 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10_000;

type SyncDeps = {
  config?: MemosConfig;
  client?: MemosClient;
  now?: () => Date;
};

type MirrorRow = {
  id: string;
  memosName: string;
  contentHash: string;
  updateTime: Date;
  deletedAt: Date | null;
};

type UpsertOutcome = "created" | "updated" | "unchanged" | "skipped" | "tombstoned";

function errorCodeOf(error: unknown): string {
  if (isAppError(error)) {
    return error.code;
  }
  return "MEMOS_UNAVAILABLE";
}

function countAuditJson(result: DiarySyncResultDto): string {
  return JSON.stringify({
    mode: result.mode,
    created: result.created,
    updated: result.updated,
    unchanged: result.unchanged,
    tombstoned: result.tombstoned,
    failed: result.failed,
    complete: result.complete,
    errorCode: result.errorCode,
  });
}

export function createDiarySyncService(deps: SyncDeps = {}) {
  const config = deps.config ?? memosConfigFromEnv();
  const nowFn = deps.now ?? (() => new Date());
  let client: MemosClient | null = deps.client ?? null;
  let cachedCreator: { name: string; at: number } | null = null;

  function getClient(): MemosClient {
    if (!config.configured) {
      throw new AppError("MEMOS_UNCONFIGURED", config.error ?? "Memos 配置不完整");
    }
    if (client === null) {
      client = createMemosClient(config);
    }
    return client;
  }

  function assertSyncEnabled(): void {
    if (!config.syncEnabled) {
      throw new AppError("DIARY_DISABLED", "日记同步未启用");
    }
    if (!config.configured) {
      throw new AppError("MEMOS_UNCONFIGURED", config.error ?? "Memos 配置不完整");
    }
  }

  async function ensureState(ctx: ServiceContext): Promise<void> {
    await ctx.prisma.diarySyncState.upsert({
      where: { id: SYNC_STATE_ID },
      create: { id: SYNC_STATE_ID, provider: "memos" },
      update: {},
    });
  }

  async function acquireLock(ctx: ServiceContext, now: Date): Promise<string | null> {
    await ensureState(ctx);
    const token = randomUUID();
    const updated = await ctx.prisma.diarySyncState.updateMany({
      where: {
        id: SYNC_STATE_ID,
        OR: [{ lockExpiresAt: null }, { lockExpiresAt: { lt: now } }],
      },
      data: {
        lockToken: token,
        lockExpiresAt: new Date(now.getTime() + LOCK_TTL_MS),
        syncStatus: "RUNNING",
      },
    });
    return updated.count === 1 ? token : null;
  }

  async function releaseLock(ctx: ServiceContext, token: string, status: string): Promise<void> {
    await ctx.prisma.diarySyncState.updateMany({
      where: { id: SYNC_STATE_ID, lockToken: token },
      data: { lockToken: null, lockExpiresAt: null, syncStatus: status },
    });
  }

  async function resolveCreatorName(): Promise<string> {
    const now = Date.now();
    if (cachedCreator !== null && now - cachedCreator.at < 5 * 60 * 1000) {
      return cachedCreator.name;
    }
    const user = await getClient().getCurrentUser();
    cachedCreator = { name: user.name, at: now };
    return user.name;
  }

  function toMirrorFields(memo: MemosMemoDto, timeZone: string, syncedAt: Date) {
    const contentHash = computeDiaryContentHash({
      content: memo.content,
      tags: memo.tags,
      createTime: memo.createTime.toISOString(),
      updateTime: memo.updateTime.toISOString(),
      displayTime: memo.displayTime?.toISOString() ?? null,
    });
    const anchor = memo.displayTime ?? memo.createTime;
    return {
      memosName: memo.name,
      memosUid: memo.uid,
      content: memo.content,
      contentHash,
      creatorName: memo.creatorName,
      visibility: memo.visibility,
      parentMemosName: memo.parentMemosName,
      tagsJson: JSON.stringify(memo.tags),
      attachmentsJson: memo.attachments.length > 0 ? JSON.stringify(memo.attachments) : null,
      metadataJson: memo.state === null ? null : JSON.stringify({ state: memo.state }),
      createTime: memo.createTime,
      updateTime: memo.updateTime,
      displayTime: memo.displayTime,
      localDate: toLocalDate(anchor, timeZone),
      syncedAt,
      deletedAt: null,
    };
  }

  async function upsertMemo(
    ctx: ServiceContext,
    memo: MemosMemoDto,
    syncedAt: Date,
  ): Promise<UpsertOutcome> {
    const existing = await ctx.prisma.diaryMemoMirror.findUnique({
      where: { memosName: memo.name },
      select: { id: true, contentHash: true, updateTime: true, deletedAt: true },
    });
    const data = toMirrorFields(memo, ctx.timeZone, syncedAt);

    if (existing === null) {
      await ctx.prisma.diaryMemoMirror.create({ data });
      return "created";
    }
    if (memo.updateTime.getTime() < existing.updateTime.getTime() && existing.deletedAt === null) {
      return "skipped";
    }
    if (
      existing.deletedAt === null &&
      existing.contentHash === data.contentHash &&
      memo.updateTime.getTime() === existing.updateTime.getTime()
    ) {
      await ctx.prisma.diaryMemoMirror.update({
        where: { id: existing.id },
        data: { syncedAt },
      });
      return "unchanged";
    }

    await ctx.prisma.diaryMemoMirror.update({
      where: { id: existing.id },
      data,
    });
    return "updated";
  }

  async function tombstone(ctx: ServiceContext, memosName: string, at: Date): Promise<boolean> {
    const updated = await ctx.prisma.diaryMemoMirror.updateMany({
      where: { memosName, deletedAt: null },
      data: {
        content: "",
        tagsJson: "[]",
        attachmentsJson: null,
        metadataJson: null,
        deletedAt: at,
        syncedAt: at,
      },
    });
    return updated.count > 0;
  }

  async function reconcileMissing(
    ctx: ServiceContext,
    seen: ReadonlySet<string>,
    at: Date,
  ): Promise<number> {
    const locals = await ctx.prisma.diaryMemoMirror.findMany({
      where: { deletedAt: null },
      select: { id: true, memosName: true },
    });
    const missingIds = locals
      .filter((row) => !seen.has(row.memosName))
      .map((row) => row.id);
    let tombstoned = 0;
    for (let index = 0; index < missingIds.length; index += 400) {
      const chunk = missingIds.slice(index, index + 400);
      const updated = await ctx.prisma.diaryMemoMirror.updateMany({
        where: { id: { in: chunk } },
        data: {
          content: "",
          tagsJson: "[]",
          attachmentsJson: null,
          metadataJson: null,
          deletedAt: at,
          syncedAt: at,
        },
      });
      tombstoned += updated.count;
    }
    return tombstoned;
  }

  async function runFullSync(ctx: ServiceContext, startedAt: Date): Promise<DiarySyncResultDto> {
    const memosClient = getClient();
    const creatorName = await resolveCreatorName();
    const filter = defaultTopLevelFilter(creatorName);
    const seen = new Set<string>();
    const tokens = new Set<string>();
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let failed = 0;
    let skipped = 0;
    let pageToken: string | null = null;
    let pages = 0;

    while (true) {
      const page = await memosClient.listMemos({ pageSize: PAGE_SIZE, pageToken, filter });
      pages += 1;
      if (pages > MAX_PAGES) {
        throw new AppError("SYNC_INCOMPLETE", "Memos 分页数量超过上限");
      }
      const rows: MirrorRow[] = await ctx.prisma.diaryMemoMirror.findMany({
        where: { memosName: { in: page.memos.map((memo) => memo.name) } },
        select: { id: true, memosName: true, contentHash: true, updateTime: true, deletedAt: true },
      });
      const existingByName = new Map(rows.map((row) => [row.memosName, row]));

      for (const memo of page.memos) {
        if (memo.parentMemosName !== null) {
          continue;
        }
        if (memo.creatorName !== null && memo.creatorName !== creatorName) {
          continue;
        }
        seen.add(memo.name);
        try {
          const existing = existingByName.get(memo.name) ?? null;
          if (
            existing !== null &&
            memo.updateTime.getTime() < existing.updateTime.getTime() &&
            existing.deletedAt === null
          ) {
            skipped += 1;
            continue;
          }
          if (
            existing !== null &&
            existing.deletedAt === null &&
            existing.contentHash ===
              computeDiaryContentHash({
                content: memo.content,
                tags: memo.tags,
                createTime: memo.createTime.toISOString(),
                updateTime: memo.updateTime.toISOString(),
                displayTime: memo.displayTime?.toISOString() ?? null,
              }) &&
            memo.updateTime.getTime() === existing.updateTime.getTime()
          ) {
            await ctx.prisma.diaryMemoMirror.update({
              where: { id: existing.id },
              data: { syncedAt: ctx.now },
            });
            unchanged += 1;
            continue;
          }
          const outcome = await upsertMemo(ctx, memo, ctx.now);
          if (outcome === "created") {
            created += 1;
          } else if (outcome === "updated") {
            updated += 1;
          } else if (outcome === "unchanged") {
            unchanged += 1;
          } else {
            skipped += 1;
          }
        } catch {
          failed += 1;
        }
      }

      if (page.nextPageToken === null) {
        break;
      }
      if (tokens.has(page.nextPageToken)) {
        throw new AppError("SYNC_INCOMPLETE", "Memos 分页游标重复，已中止对账");
      }
      tokens.add(page.nextPageToken);
      pageToken = page.nextPageToken;
    }

    const complete = failed === 0;
    let tombstoned = 0;
    if (complete) {
      tombstoned = await reconcileMissing(ctx, seen, ctx.now);
    }

    const finishedAt = ctx.now;
    const result: DiarySyncResultDto = {
      mode: "full",
      created,
      updated,
      unchanged,
      tombstoned,
      failed,
      skipped,
      complete,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      errorCode: complete ? null : "SYNC_INCOMPLETE",
    };

    await ctx.prisma.diarySyncState.update({
      where: { id: SYNC_STATE_ID },
      data: {
        lastFullSyncAt: finishedAt,
        ...(complete
          ? { lastSuccessfulFullSyncAt: finishedAt, lastErrorCode: null, lastErrorAt: null }
          : { lastErrorCode: "SYNC_INCOMPLETE", lastErrorAt: finishedAt }),
      },
    });
    await ctx.recordAudit({
      action: "DIARY_SYNC_COMPLETED",
      entityType: "DiarySync",
      entityId: SYNC_STATE_ID,
      actor: "SYSTEM",
      afterJson: countAuditJson(result),
    });
    return result;
  }

  async function runIncrementalSync(ctx: ServiceContext, startedAt: Date): Promise<DiarySyncResultDto> {
    const memosClient = getClient();
    const creatorName = await resolveCreatorName();
    const pending = await ctx.prisma.diaryWebhookEvent.findMany({
      where: { status: { in: ["PENDING", "FAILED"] } },
      orderBy: { receivedAt: "asc" },
      take: 50,
      select: { id: true, webhookId: true, activityType: true, memosName: true },
    });

    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let tombstoned = 0;
    let failed = 0;
    let skipped = 0;

    if (pending.length === 0) {
      // 手动增量：拉取最近一页，覆盖没有 Webhook 的常见场景。
      const page = await memosClient.listMemos({
        pageSize: PAGE_SIZE,
        filter: defaultTopLevelFilter(creatorName),
      });
      for (const memo of page.memos) {
        if (memo.parentMemosName !== null) continue;
        if (memo.creatorName !== null && memo.creatorName !== creatorName) continue;
        try {
          const outcome = await upsertMemo(ctx, memo, ctx.now);
          if (outcome === "created") created += 1;
          else if (outcome === "updated") updated += 1;
          else if (outcome === "unchanged") unchanged += 1;
          else skipped += 1;
        } catch {
          failed += 1;
        }
      }
    } else {
      for (const event of pending) {
        const action = classifyWebhookActivity(event.activityType);
        try {
          const outcome = await applyEvent(ctx, event.memosName, action, creatorName);
          if (outcome === "created") created += 1;
          else if (outcome === "updated") updated += 1;
          else if (outcome === "unchanged") unchanged += 1;
          else if (outcome === "tombstoned") tombstoned += 1;
          else skipped += 1;
          await ctx.prisma.diaryWebhookEvent.update({
            where: { id: event.id },
            data: {
              status: action === "ignore" ? "IGNORED" : "PROCESSED",
              processedAt: ctx.now,
              attemptCount: { increment: 1 },
              lastErrorCode: null,
            },
          });
        } catch (error) {
          failed += 1;
          await ctx.prisma.diaryWebhookEvent.update({
            where: { id: event.id },
            data: {
              status: "FAILED",
              processedAt: ctx.now,
              attemptCount: { increment: 1 },
              lastErrorCode: errorCodeOf(error),
            },
          });
        }
      }
    }

    const finishedAt = ctx.now;
    const result: DiarySyncResultDto = {
      mode: "incremental",
      created,
      updated,
      unchanged,
      tombstoned,
      failed,
      skipped,
      complete: failed === 0,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      errorCode: failed === 0 ? null : "SYNC_INCOMPLETE",
    };
    await ctx.prisma.diarySyncState.update({
      where: { id: SYNC_STATE_ID },
      data: {
        lastIncrementalSyncAt: finishedAt,
        ...(failed === 0
          ? { lastErrorCode: null, lastErrorAt: null }
          : { lastErrorCode: "SYNC_INCOMPLETE", lastErrorAt: finishedAt }),
      },
    });
    await ctx.recordAudit({
      action: "DIARY_SYNC_COMPLETED",
      entityType: "DiarySync",
      entityId: SYNC_STATE_ID,
      actor: "SYSTEM",
      afterJson: countAuditJson(result),
    });
    return result;
  }

  async function applyEvent(
    ctx: ServiceContext,
    memosName: string | null,
    action: WebhookAction,
    creatorName: string,
  ): Promise<UpsertOutcome> {
    if (memosName === null) {
      return "skipped";
    }
    if (action === "ignore") {
      return "skipped";
    }
    if (action === "delete") {
      const changed = await tombstone(ctx, memosName, ctx.now);
      return changed ? "tombstoned" : "unchanged";
    }
    const memo = await getClient().getMemo(memosName);
    if (memo === null) {
      const changed = await tombstone(ctx, memosName, ctx.now);
      return changed ? "tombstoned" : "unchanged";
    }
    if (memo.parentMemosName !== null) {
      return "skipped";
    }
    if (memo.creatorName !== null && memo.creatorName !== creatorName) {
      return "skipped";
    }
    return upsertMemo(ctx, memo, ctx.now);
  }

  return {
    config,

    async testConnection(): Promise<{
      connected: boolean;
      baseUrlHost: string | null;
      apiBasePath: string;
      accountLabel: string | null;
      message: string;
      errorCode: string | null;
    }> {
      try {
        const user = await getClient().getCurrentUser();
        return {
          connected: true,
          baseUrlHost: config.host,
          apiBasePath: config.apiBasePath,
          accountLabel: user.displayName ?? user.username ?? user.name,
          message: "已连接到 Memos，令牌有效。",
          errorCode: null,
        };
      } catch (error) {
        return {
          connected: false,
          baseUrlHost: config.host,
          apiBasePath: config.apiBasePath,
          accountLabel: null,
          message: isAppError(error) ? error.message : "连接 Memos 失败",
          errorCode: errorCodeOf(error),
        };
      }
    },

    async sync(mode: "incremental" | "full", ctx: ServiceContext): Promise<DiarySyncResultDto> {
      assertSyncEnabled();
      const startedAt = ctx.now;
      const token = await acquireLock(ctx, startedAt);
      if (token === null) {
        throw new AppError("SYNC_ALREADY_RUNNING", "已有同步任务正在执行");
      }
      try {
        const result =
          mode === "full" ? await runFullSync(ctx, startedAt) : await runIncrementalSync(ctx, startedAt);
        await releaseLock(ctx, token, "IDLE");
        return result;
      } catch (error) {
        const code = errorCodeOf(error);
        await ctx.prisma.diarySyncState.update({
          where: { id: SYNC_STATE_ID },
          data: { lastErrorCode: code, lastErrorAt: nowFn() },
        });
        await releaseLock(ctx, token, "ERROR");
        throw error;
      }
    },

    /**
     * 处理单个 Webhook 事件：先落库去重，再按 resource name 重新 GET 权威内容。
     * 重复 webhook-id 在已处理时返回 duplicate；失败/待处理时重试。
     */
    async processWebhook(
      input: { webhookId: string; activityType: string; memosName: string },
      ctx: ServiceContext,
    ): Promise<{
      status: "processed" | "ignored" | "duplicate";
      outcome: UpsertOutcome | "duplicate";
    }> {
      assertSyncEnabled();
      let eventId: string;
      try {
        const created = await ctx.prisma.diaryWebhookEvent.create({
          data: {
            webhookId: input.webhookId,
            activityType: input.activityType,
            memosName: input.memosName,
            attemptCount: 1,
          },
          select: { id: true },
        });
        eventId = created.id;
      } catch (error) {
        if ((error as { code?: string }).code !== "P2002") {
          throw error;
        }
        const existing = await ctx.prisma.diaryWebhookEvent.findUnique({
          where: { webhookId: input.webhookId },
          select: { id: true, status: true },
        });
        if (existing === null) {
          throw error;
        }
        if (existing.status === "PROCESSED" || existing.status === "IGNORED") {
          return { status: "duplicate", outcome: "duplicate" };
        }
        eventId = existing.id;
        await ctx.prisma.diaryWebhookEvent.update({
          where: { id: eventId },
          data: { attemptCount: { increment: 1 } },
        });
      }

      const action = classifyWebhookActivity(input.activityType);
      try {
        const creatorName = await resolveCreatorName();
        const outcome = await applyEvent(ctx, input.memosName, action, creatorName);
        const status = action === "ignore" ? "ignored" : "processed";
        await ctx.prisma.diaryWebhookEvent.update({
          where: { id: eventId },
          data: {
            status: action === "ignore" ? "IGNORED" : "PROCESSED",
            processedAt: ctx.now,
            lastErrorCode: null,
          },
        });
        return { status, outcome };
      } catch (error) {
        await ctx.prisma.diaryWebhookEvent.update({
          where: { id: eventId },
          data: {
            status: "FAILED",
            processedAt: ctx.now,
            lastErrorCode: errorCodeOf(error),
          },
        });
        throw error;
      }
    },

    async clearMirror(ctx: ServiceContext): Promise<{ memos: number; analyses: number; events: number }> {
      const [memos, analyses, events] = await ctx.prisma.$transaction([
        ctx.prisma.diaryMemoMirror.deleteMany(),
        ctx.prisma.diaryAnalysisRun.deleteMany(),
        ctx.prisma.diaryWebhookEvent.deleteMany(),
      ]);
      await ctx.prisma.diarySyncState.updateMany({
        where: { id: SYNC_STATE_ID },
        data: {
          lastErrorCode: null,
          lastErrorAt: null,
          syncStatus: "IDLE",
          lockToken: null,
          lockExpiresAt: null,
        },
      });
      await ctx.recordAudit({
        action: "DIARY_MIRROR_CLEARED",
        entityType: "DiarySync",
        entityId: SYNC_STATE_ID,
        actor: "OWNER",
        afterJson: JSON.stringify({ memos: memos.count, analyses: analyses.count, events: events.count }),
      });
      return { memos: memos.count, analyses: analyses.count, events: events.count };
    },
  };
}

export type DiarySyncService = ReturnType<typeof createDiarySyncService>;
