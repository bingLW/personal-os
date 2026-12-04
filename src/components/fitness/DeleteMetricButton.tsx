"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { deleteJson } from "@/lib/api/client";

/** 身体指标行内「删除」入口（二次确认，取消 / Esc / 点遮罩零请求）。 */
export function DeleteMetricButton({
  metric,
}: {
  metric: { id: string; measuredLocalDate: string; label: string };
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function handleOpen(): void {
    setError("");
    setBusy(false);
    dialogRef.current?.showModal();
  }

  function handleClose(): void {
    dialogRef.current?.close();
  }

  async function handleConfirm(): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");

    const result = await deleteJson(`/api/fitness/metrics/${metric.id}`);
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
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
      <Button variant="ghost" onClick={handleOpen} aria-label={`删除 ${metric.measuredLocalDate} 的指标`}>
        删除
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto max-h-[85vh] w-[min(92vw,30rem)] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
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
        onClose={() => {
          setBusy(false);
          setError("");
        }}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-ink text-base font-semibold">
              删除这条身体指标？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">删除后无法恢复。</p>
          </header>

          <p className="text-ink text-sm">
            {metric.label} · {metric.measuredLocalDate}
          </p>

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
