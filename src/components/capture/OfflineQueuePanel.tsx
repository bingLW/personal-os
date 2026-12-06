"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { listPendingCaptures } from "@/lib/offline/idb";
import { removeLocalCapture, syncOfflineQueue } from "@/lib/offline/sync-client";
import {
  OFFLINE_QUEUE_CHANGED_EVENT,
  PENDING_CAPTURE_STATUS_LABELS,
  type PendingCapture,
} from "@/lib/offline/types";
import { CAPTURE_DOMAIN_LABELS } from "@/modules/work/enums";

function previewOf(text: string): string {
  return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", { hour12: false });
}

function domainLabelOf(value: string): string {
  return (CAPTURE_DOMAIN_LABELS as Record<string, string>)[value] ?? value;
}

function subscribeOnline(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

/**
 * 本机离线队列面板。
 *
 * - 队列存在 IndexedDB，刷新 / 重开浏览器仍在；同步成功才从本机删除。
 * - 打开页面、网络恢复、队列变化时自动尝试同步；也可手动「立即同步」。
 * - 冲突记录不再自动重试，由用户选择保留服务端并移除本地。
 */
export function OfflineQueuePanel() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [records, setRecords] = useState<PendingCapture[]>([]);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PendingCapture | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // 读取结果在异步回调里落状态，effect 体内不直接 setState（避免级联渲染）。
  const refresh = useCallback(() => {
    listPendingCaptures().then(
      (rows) => {
        setRecords(rows);
        setLoadError("");
      },
      () => {
        setLoadError("当前浏览器无法读取本机离线队列（IndexedDB 不可用）。");
      },
    );
  }, []);

  const runSync = useCallback(async () => {
    let rows: PendingCapture[];
    try {
      rows = await listPendingCaptures();
    } catch {
      setNotice("同步失败：本机离线队列暂时不可用。");
      return;
    }
    if (rows.length === 0) {
      setNotice("");
      refresh();
      return;
    }
    if (!navigator.onLine) {
      setNotice("当前处于离线状态，联网后会自动同步。");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const summary = await syncOfflineQueue();
      if (summary.stoppedByAuth) {
        router.replace("/login");
        router.refresh();
        return;
      }
      if (summary.synced > 0) {
        setNotice(`已同步 ${summary.synced} 条记录。`);
        router.refresh();
      } else if (summary.conflicts > 0) {
        setNotice(`有 ${summary.conflicts} 条记录在服务端已存在且内容不同，请处理后重试。`);
      } else if (summary.failed > 0) {
        setNotice("同步未完成，记录仍保存在本机，可稍后重试。");
      }
    } catch {
      setNotice("同步失败：本机离线队列暂时不可用。");
    } finally {
      setBusy(false);
      refresh();
    }
  }, [refresh, router]);

  useEffect(() => {
    refresh();

    const handleChanged = () => {
      refresh();
    };
    const handleOnline = () => {
      void runSync();
    };

    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handleChanged);
    window.addEventListener("online", handleOnline);
    // 打开页面时延后一拍自动同步，避免 effect 体内同步 setState 造成级联渲染。
    const timer = window.setTimeout(() => {
      void runSync();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handleChanged);
      window.removeEventListener("online", handleOnline);
    };
  }, [refresh, runSync]);

  function openDeleteDialog(record: PendingCapture): void {
    setDeleteBusy(false);
    setDeleteTarget(record);
    dialogRef.current?.showModal();
  }

  function closeDeleteDialog(): void {
    if (deleteBusy) {
      return;
    }
    dialogRef.current?.close();
  }

  async function confirmDelete(): Promise<void> {
    if (deleteTarget === null || deleteBusy) {
      return;
    }
    setDeleteBusy(true);
    try {
      await removeLocalCapture(deleteTarget.clientCaptureId);
      dialogRef.current?.close();
      setNotice("已从本机队列移除；服务端数据不受影响。");
    } catch {
      setNotice("移除失败：本机离线队列暂时不可用。");
    } finally {
      setDeleteBusy(false);
      setDeleteTarget(null);
      refresh();
    }
  }

  if (records.length === 0 && notice === "" && loadError === "") {
    return null;
  }

  return (
    <section
      aria-labelledby={`${titleId}-heading`}
      className="border-border bg-surface rounded-lg border p-4 md:p-6"
    >
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 id={`${titleId}-heading`} className="text-ink text-base font-semibold">
            本机待同步（{records.length}）
          </h2>
          <p className="text-ink-muted text-sm leading-relaxed">
            这些记录只保存在当前浏览器；同步成功前不会进入服务端备份。
            {online ? "当前已联网。" : "当前处于离线状态，联网后会自动同步。"}
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void runSync();
          }}
          disabled={busy || !online}
          aria-busy={busy}
        >
          {busy ? <Spinner label="正在同步" /> : null}
          {busy ? "同步中…" : "立即同步"}
        </Button>
      </header>

      {loadError === "" ? null : (
        <p role="alert" className="text-danger text-sm">
          {loadError}
        </p>
      )}
      {notice === "" ? null : (
        <p role="status" className="text-ink-muted mb-3 text-sm">
          {notice}
        </p>
      )}

      <ul className="space-y-3">
        {records.map((record) => {
          const statusLabel =
            record.conflict === undefined
              ? PENDING_CAPTURE_STATUS_LABELS[record.syncStatus]
              : "冲突";
          return (
            <li
              key={record.clientCaptureId}
              className="border-border bg-surface-muted rounded-md border p-3"
            >
              <p className="text-ink text-sm break-words whitespace-pre-wrap">
                {previewOf(record.rawText)}
              </p>
              <p className="text-ink-muted mt-2 text-xs">
                {CAPTURE_DOMAIN_LABELS[record.domain]} · {timeOf(record.occurredAt)} · {statusLabel}
                {record.retryCount > 0 ? ` · 已尝试 ${record.retryCount} 次` : ""}
              </p>

              {record.lastError === undefined ? null : (
                <p
                  role={record.conflict === undefined ? "alert" : undefined}
                  className="text-danger mt-1 text-xs"
                >
                  {record.lastError}
                </p>
              )}

              {record.conflict === undefined ? null : (
                <div className="border-border bg-surface mt-2 space-y-1 rounded border p-2">
                  <p className="text-ink-muted text-xs">服务端已有相同标识的记录，内容为：</p>
                  <p className="text-ink text-xs break-words whitespace-pre-wrap">
                    {previewOf(record.conflict.serverRawText)}
                  </p>
                  <p className="text-ink-subtle text-xs">
                    领域：{domainLabelOf(record.conflict.serverDomain)}。本地副本未覆盖服务端。
                  </p>
                </div>
              )}

              <div className="mt-2 flex flex-wrap gap-2">
                {record.syncStatus === "failed" && record.conflict === undefined ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void runSync();
                    }}
                    disabled={busy || !online}
                  >
                    重试同步
                  </Button>
                ) : null}
                {record.syncStatus === "failed" ? (
                  <Button variant="ghost" onClick={() => openDeleteDialog(record)}>
                    {record.conflict === undefined ? "删除本机副本" : "保留服务端并移除本地"}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <dialog
        ref={dialogRef}
        aria-labelledby={`${titleId}-delete-title`}
        className="border-border bg-surface text-ink m-auto max-h-[85vh] w-[min(92vw,30rem)] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeDeleteDialog();
          }
        }}
        onCancel={(event) => {
          if (deleteBusy) {
            event.preventDefault();
          }
        }}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={`${titleId}-delete-title`} className="text-ink text-base font-semibold">
              从本机队列移除？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              只删除当前浏览器里的待同步副本，服务端已有数据不受影响。移除后无法恢复这条草稿。
            </p>
          </header>

          {deleteTarget === null ? null : (
            <p className="border-border bg-surface-muted text-ink max-h-40 overflow-y-auto rounded-md border p-3 text-sm break-words whitespace-pre-wrap">
              {previewOf(deleteTarget.rawText)}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={closeDeleteDialog} disabled={deleteBusy}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void confirmDelete();
              }}
              disabled={deleteBusy}
              aria-busy={deleteBusy}
            >
              {deleteBusy ? "移除中…" : "确认移除"}
            </Button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
