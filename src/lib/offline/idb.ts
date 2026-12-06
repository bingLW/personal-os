"use client";

import type {
  EnqueueCaptureInput,
  PendingCapture,
} from "./types";

/**
 * IndexedDB 待同步队列。只在浏览器组件里调用。
 *
 * 数据库/对象仓库版本固定为 1；字段变化时升版本并写迁移。
 * 所有写操作以事务 `oncomplete` 为准，避免请求成功但事务未提交。
 */

const DB_NAME = "personal-os-offline";
const DB_VERSION = 1;
const STORE_NAME = "pendingCaptures";

export class OfflineQueueUnavailableError extends Error {
  constructor() {
    super("当前浏览器无法使用离线暂存（IndexedDB 不可用）");
    this.name = "OfflineQueueUnavailableError";
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function getIndexedDb(): IDBFactory {
  if (typeof indexedDB === "undefined") {
    throw new OfflineQueueUnavailableError();
  }
  return indexedDB;
}

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise !== null) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = getIndexedDb().open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new OfflineQueueUnavailableError());
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "clientCaptureId" });
        store.createIndex("createdAt", "createdAt");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new OfflineQueueUnavailableError());
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new OfflineQueueUnavailableError());
    };
  });

  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 请求失败"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB 事务失败"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB 事务中止"));
  });
}

export async function isOfflineQueueAvailable(): Promise<boolean> {
  try {
    await openDatabase();
    return true;
  } catch {
    return false;
  }
}

export async function listPendingCaptures(): Promise<PendingCapture[]> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readonly");
  const rows = await requestResult(transaction.objectStore(STORE_NAME).getAll());
  await transactionDone(transaction);
  return (rows as PendingCapture[]).sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
}

export async function putPendingCapture(record: PendingCapture): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).put(record);
  await transactionDone(transaction);
}

export async function deletePendingCapture(clientCaptureId: string): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).delete(clientCaptureId);
  await transactionDone(transaction);
}

export async function enqueuePendingCapture(input: EnqueueCaptureInput): Promise<PendingCapture> {
  const now = new Date().toISOString();
  const record: PendingCapture = {
    clientCaptureId: input.clientCaptureId ?? crypto.randomUUID(),
    rawText: input.rawText,
    domain: input.domain,
    occurredAt: input.occurredAt,
    createdAt: now,
    syncStatus: "pending",
    retryCount: 0,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
  };
  await putPendingCapture(record);
  return record;
}
