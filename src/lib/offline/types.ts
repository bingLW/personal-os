import type { CaptureDomain } from "@/modules/work/enums";

export const PENDING_CAPTURE_STATUSES = ["pending", "syncing", "failed"] as const;
export type PendingCaptureStatus = (typeof PENDING_CAPTURE_STATUSES)[number];

export const PENDING_CAPTURE_STATUS_LABELS: Record<PendingCaptureStatus, string> = {
  pending: "待同步",
  syncing: "同步中",
  failed: "同步失败",
};

export type PendingCaptureConflict = {
  serverRawText: string;
  serverDomain: string;
};

/**
 * 本机待同步记录（IndexedDB `pendingCaptures`）。
 *
 * 只存快速记录所需字段，不存任何凭据。`clientCaptureId` 与草稿一一对应，
 * 重试必须复用同一个值；服务端用它做幂等。
 */
export type PendingCapture = {
  clientCaptureId: string;
  rawText: string;
  domain: CaptureDomain;
  projectId?: string;
  /** 入队时定稿的 UTC 时刻，重试不再变化。 */
  occurredAt: string;
  createdAt: string;
  syncStatus: PendingCaptureStatus;
  retryCount: number;
  lastError?: string;
  conflict?: PendingCaptureConflict;
};

export type EnqueueCaptureInput = {
  /** 与失败请求复用同一个幂等键；缺省时新生成 UUID。 */
  clientCaptureId?: string;
  rawText: string;
  domain: CaptureDomain;
  projectId?: string;
  occurredAt: string;
};

export const OFFLINE_QUEUE_CHANGED_EVENT = "personal-os:offline-queue-changed";
