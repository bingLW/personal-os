"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { deleteJson } from "@/lib/api/client";

/**
 * 收件箱里的「删除」入口（B7「删除有确认」）。
 *
 * 三条约定：
 * 1. **二次确认**：入口按钮只开对话框，真正的 `DELETE` 只有点「确认删除」才发；
 *    关掉对话框（取消 / Esc / 点遮罩）零请求、零写入。
 * 2. **说清后果**：删除不可恢复，但由它生成的任务 / RAID / 工作日志会保留，
 *    只是不再显示「来自快速记录」——这一点必须写在确认页里，不能让用户以为
 *    删草稿会连带删掉已经做的工作。
 * 3. **提交中不关窗**：请求在途时禁止 Esc / 遮罩关闭，避免"以为取消了其实删了"。
 *
 * 用原生 `<dialog>` + `showModal()`，焦点陷阱与 Esc 语义交给浏览器。
 */
export function DeleteCaptureButton({
  capture,
}: {
  capture: { id: string; rawText: string };
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const preview =
    capture.rawText.length > 80 ? `${capture.rawText.slice(0, 80)}…` : capture.rawText;

  function handleOpen(): void {
    setError("");
    setBusy(false);
    dialogRef.current?.showModal();
  }

  function handleClose(): void {
    dialogRef.current?.close();
  }

  function handleDialogClose(): void {
    setBusy(false);
    setError("");
  }

  async function handleConfirm(): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");

    const result = await deleteJson(`/api/captures/${capture.id}`);
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      // 记录已经被别处删掉：不是错误，关窗刷新即可。
      if (result.status === 404) {
        dialogRef.current?.close();
        router.refresh();
        return;
      }
      setError(result.message);
      return;
    }

    dialogRef.current?.close();
    router.refresh();
  }

  return (
    <>
      <Button variant="ghost" onClick={handleOpen}>
        删除
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto w-[min(92vw,30rem)] max-h-[85vh] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current && !busy) {
            handleClose();
          }
        }}
        onCancel={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
        onClose={handleDialogClose}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-ink text-base font-semibold">
              删除这条快速记录？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              删除后无法恢复。由它生成的任务、RAID 条目或工作日志<b>会保留</b>
              ，只是不再显示「来自快速记录」的来源链接。
            </p>
          </header>

          <div className="space-y-1.5">
            <p className="text-ink text-sm font-medium">将要删除的原文</p>
            <p className="border-border bg-surface-muted text-ink max-h-40 overflow-y-auto rounded-md border p-3 text-sm break-words whitespace-pre-wrap">
              {preview}
            </p>
          </div>

          {error === "" ? null : (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={handleClose} disabled={busy}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void handleConfirm();
              }}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? "删除中…" : "确认删除"}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
