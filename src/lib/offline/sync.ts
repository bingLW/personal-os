import type { PendingCapture } from "./types";

/**
 * 同步编排（与浏览器 API 解耦，便于单测）。
 *
 * 规则（phase3-design.md P3-D3 / P3-D4 / P3-D6）：
 * - 逐条发送，成功即从队列删除；
 * - 网络/服务端失败保留本地并累计 `retryCount`，状态转 `failed`；
 * - 服务端已有同 `clientCaptureId` 但内容不同 → 标记冲突，保留本地，自动同步不再重试；
 * - 401 立即停止并交回调用方跳登录，剩余记录保持原状。
 */

export type SyncSendOutcome =
  | { kind: "saved"; rawText: string; domain: string }
  | { kind: "unauthorized" }
  | { kind: "failed"; error: string };

export type SyncStore = {
  list(): Promise<PendingCapture[]>;
  save(record: PendingCapture): Promise<void>;
  remove(clientCaptureId: string): Promise<void>;
};

export type SyncSummary = {
  synced: number;
  failed: number;
  conflicts: number;
  stoppedByAuth: boolean;
};

export const SYNC_CONFLICT_MESSAGE = "服务端已存在相同记录但内容不同，未覆盖";
export const SYNC_NETWORK_MESSAGE = "网络异常，稍后会自动重试";

/** 同一条 `clientCaptureId` 在服务端的内容与本地不一致时视为冲突。 */
export function isConflict(
  local: { rawText: string; domain: string },
  server: { rawText: string; domain: string },
): boolean {
  return local.rawText !== server.rawText || local.domain !== server.domain;
}

export async function syncPendingCaptures({
  store,
  send,
}: {
  store: SyncStore;
  send: (record: PendingCapture) => Promise<SyncSendOutcome>;
}): Promise<SyncSummary> {
  const summary: SyncSummary = { synced: 0, failed: 0, conflicts: 0, stoppedByAuth: false };
  const records = await store.list();

  for (const record of records) {
    // 冲突已定论，等用户选择「保留服务端并移除本地」；重复发送只会反复冲突。
    if (record.conflict !== undefined) {
      continue;
    }

    // 上次中断可能留下 syncing，按待同步继续处理。
    if (record.syncStatus !== "syncing") {
      await store.save({ ...record, syncStatus: "syncing" });
    }

    const outcome = await send(record);

    if (outcome.kind === "unauthorized") {
      await store.save({ ...record, syncStatus: "pending" });
      summary.stoppedByAuth = true;
      break;
    }

    if (outcome.kind === "saved") {
      if (isConflict(record, outcome)) {
        await store.save({
          ...record,
          syncStatus: "failed",
          retryCount: record.retryCount + 1,
          lastError: SYNC_CONFLICT_MESSAGE,
          conflict: { serverRawText: outcome.rawText, serverDomain: outcome.domain },
        });
        summary.conflicts += 1;
        continue;
      }
      await store.remove(record.clientCaptureId);
      summary.synced += 1;
      continue;
    }

    await store.save({
      ...record,
      syncStatus: "failed",
      retryCount: record.retryCount + 1,
      lastError: outcome.error,
    });
    summary.failed += 1;
  }

  return summary;
}

/** 合并并发调用：同步按钮、online 事件、重新打开页面可能同时触发。 */
export function createSingleFlight<T>(task: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () => {
    if (inFlight === null) {
      inFlight = task().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  };
}
