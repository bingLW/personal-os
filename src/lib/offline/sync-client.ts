"use client";

import { postJsonData } from "@/lib/api/client";
import {
  deletePendingCapture,
  enqueuePendingCapture,
  listPendingCaptures,
  putPendingCapture,
} from "./idb";
import {
  createSingleFlight,
  syncPendingCaptures,
  type SyncSendOutcome,
  type SyncStore,
  type SyncSummary,
} from "./sync";
import {
  OFFLINE_QUEUE_CHANGED_EVENT,
  type EnqueueCaptureInput,
  type PendingCapture,
} from "./types";

type CaptureSyncResponse = {
  capture: { rawText: string; domain: string };
  created: boolean;
};

const browserStore: SyncStore = {
  list: listPendingCaptures,
  save: putPendingCapture,
  remove: deletePendingCapture,
};

async function sendCapture(record: PendingCapture): Promise<SyncSendOutcome> {
  const result = await postJsonData<CaptureSyncResponse>("/api/captures", {
    clientCaptureId: record.clientCaptureId,
    rawText: record.rawText,
    domain: record.domain,
    occurredAt: record.occurredAt,
    source: "PWA_OFFLINE",
    ...(record.projectId === undefined ? {} : { projectId: record.projectId }),
  });

  if (!result.ok) {
    if (result.status === 401) {
      return { kind: "unauthorized" };
    }
    return { kind: "failed", error: result.message };
  }

  return {
    kind: "saved",
    rawText: result.data.capture.rawText,
    domain: result.data.capture.domain,
  };
}

/**
 * 队列变化通知（同页组件 + 其它标签页都会收到）。
 * 同步成功 / 新增 / 删除 / 失败都发一次，面板据此刷新。
 */
export function notifyOfflineQueueChanged(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGED_EVENT));
}

export async function enqueueOfflineCapture(input: EnqueueCaptureInput): Promise<PendingCapture> {
  const record = await enqueuePendingCapture(input);
  notifyOfflineQueueChanged();
  return record;
}

export async function removeLocalCapture(clientCaptureId: string): Promise<void> {
  await deletePendingCapture(clientCaptureId);
  notifyOfflineQueueChanged();
}

export const syncOfflineQueue: () => Promise<SyncSummary> = createSingleFlight(async () => {
  const summary = await syncPendingCaptures({ store: browserStore, send: sendCapture });
  notifyOfflineQueueChanged();
  return summary;
});
