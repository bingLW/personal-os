import { describe, expect, it } from "vitest";
import {
  createSingleFlight,
  isConflict,
  syncPendingCaptures,
  type SyncSendOutcome,
  type SyncStore,
} from "@/lib/offline/sync";
import type { PendingCapture } from "@/lib/offline/types";

function makeRecord(overrides: Partial<PendingCapture> = {}): PendingCapture {
  return {
    clientCaptureId: "11111111-1111-4111-8111-111111111111",
    rawText: "离线原文",
    domain: "WORK",
    occurredAt: "2026-12-06T01:00:00.000Z",
    createdAt: "2026-12-06T01:00:00.000Z",
    syncStatus: "pending",
    retryCount: 0,
    ...overrides,
  };
}

function memoryStore(initial: PendingCapture[]) {
  const rows = new Map(initial.map((record) => [record.clientCaptureId, { ...record }]));
  const saved: PendingCapture[] = [];
  const removed: string[] = [];
  const store: SyncStore = {
    async list() {
      return [...rows.values()].map((record) => ({ ...record }));
    },
    async save(record) {
      rows.set(record.clientCaptureId, { ...record });
      saved.push({ ...record });
    },
    async remove(clientCaptureId) {
      rows.delete(clientCaptureId);
      removed.push(clientCaptureId);
    },
  };
  return { store, rows, saved, removed };
}

describe("syncPendingCaptures — 成功与删除", () => {
  it("服务端内容一致时删除本地记录，统计 synced", async () => {
    const first = makeRecord();
    const second = makeRecord({
      clientCaptureId: "22222222-2222-4222-8222-222222222222",
      rawText: "第二条",
      domain: "PERSONAL",
    });
    const { store, rows, removed } = memoryStore([first, second]);
    const sent: string[] = [];
    const send = async (record: PendingCapture): Promise<SyncSendOutcome> => {
      sent.push(record.clientCaptureId);
      return { kind: "saved", rawText: record.rawText, domain: record.domain };
    };

    const summary = await syncPendingCaptures({ store, send });

    expect(summary).toEqual({ synced: 2, failed: 0, conflicts: 0, stoppedByAuth: false });
    expect(sent).toEqual([first.clientCaptureId, second.clientCaptureId]);
    expect(rows.size).toBe(0);
    expect(removed).toEqual([first.clientCaptureId, second.clientCaptureId]);
  });

  it("上次中断留下的 syncing 记录按待同步继续发送", async () => {
    const stale = makeRecord({ syncStatus: "syncing" });
    const { store, rows, saved } = memoryStore([stale]);
    const summary = await syncPendingCaptures({
      store,
      send: async (record) => ({ kind: "saved", rawText: record.rawText, domain: record.domain }),
    });

    expect(summary.synced).toBe(1);
    // 已经是 syncing 的记录无需再写一次状态，直接继续发送。
    expect(saved).toHaveLength(0);
    expect(rows.size).toBe(0);
  });
});

describe("syncPendingCaptures — 失败与冲突", () => {
  it("发送失败保留本地，累计 retryCount 并写 lastError", async () => {
    const record = makeRecord({ retryCount: 2, syncStatus: "failed" });
    const { store, rows } = memoryStore([record]);

    const summary = await syncPendingCaptures({
      store,
      send: async () => ({ kind: "failed", error: "网络异常" }),
    });

    expect(summary).toEqual({ synced: 0, failed: 1, conflicts: 0, stoppedByAuth: false });
    const kept = rows.get(record.clientCaptureId);
    expect(kept).toMatchObject({
      syncStatus: "failed",
      retryCount: 3,
      lastError: "网络异常",
    });
    expect(kept?.conflict).toBeUndefined();
  });

  it("服务端同键但内容不同 → 标记冲突、保留本地、不再自动重试", async () => {
    const record = makeRecord();
    const { store, rows, removed } = memoryStore([record]);
    let sendCount = 0;

    const summary = await syncPendingCaptures({
      store,
      send: async () => {
        sendCount += 1;
        return { kind: "saved", rawText: "服务端另一份原文", domain: "WORK" };
      },
    });

    expect(summary.conflicts).toBe(1);
    expect(summary.synced).toBe(0);
    expect(removed).toEqual([]);
    const kept = rows.get(record.clientCaptureId);
    expect(kept?.syncStatus).toBe("failed");
    expect(kept?.conflict).toEqual({ serverRawText: "服务端另一份原文", serverDomain: "WORK" });

    // 第二轮：冲突记录被跳过，不再打服务端。
    await syncPendingCaptures({
      store,
      send: async () => {
        sendCount += 1;
        return { kind: "saved", rawText: "服务端另一份原文", domain: "WORK" };
      },
    });
    expect(sendCount).toBe(1);
  });

  it("领域不同也算冲突", async () => {
    const record = makeRecord({ domain: "WORK" });
    const { store, rows } = memoryStore([record]);
    await syncPendingCaptures({
      store,
      send: async (item) => ({ kind: "saved", rawText: item.rawText, domain: "FITNESS" }),
    });
    expect(rows.get(record.clientCaptureId)?.conflict).toEqual({
      serverRawText: record.rawText,
      serverDomain: "FITNESS",
    });
  });

  it("401 立即停止，剩余记录保持原状等待重新登录", async () => {
    const first = makeRecord();
    const second = makeRecord({
      clientCaptureId: "33333333-3333-4333-8333-333333333333",
      rawText: "不应发送",
    });
    const { store, rows } = memoryStore([first, second]);
    const sent: string[] = [];

    const summary = await syncPendingCaptures({
      store,
      send: async (record) => {
        sent.push(record.clientCaptureId);
        return { kind: "unauthorized" };
      },
    });

    expect(summary.stoppedByAuth).toBe(true);
    expect(sent).toEqual([first.clientCaptureId]);
    expect(rows.get(first.clientCaptureId)?.syncStatus).toBe("pending");
    expect(rows.get(second.clientCaptureId)?.syncStatus).toBe("pending");
  });
});

describe("sync 辅助函数", () => {
  it("isConflict 同时比较原文与领域", () => {
    const local = { rawText: "原文", domain: "WORK" };
    expect(isConflict(local, { rawText: "原文", domain: "WORK" })).toBe(false);
    expect(isConflict(local, { rawText: " 原文", domain: "WORK" })).toBe(true);
    expect(isConflict(local, { rawText: "原文", domain: "PERSONAL" })).toBe(true);
  });

  it("createSingleFlight 合并在途调用，完成后允许再次执行", async () => {
    let calls = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = createSingleFlight(async () => {
      calls += 1;
      await gate;
      return calls;
    });

    const first = run();
    const second = run();
    expect(second).toBe(first);
    release?.();
    await expect(first).resolves.toBe(1);
    expect(calls).toBe(1);

    await expect(run()).resolves.toBe(2);
    expect(calls).toBe(2);
  });
});
