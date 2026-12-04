"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { postJson } from "@/lib/api/client";

/**
 * 训练记录行内「复制」入口（T26）。
 *
 * 复制需要目标日期：用原生 `<dialog>` + `type="date"`，默认值是服务端按 owner
 * 时区算好的今天（`todayLocalDate`），**不**在客户端用 `new Date()` 推算。
 * 取消 / Esc / 点遮罩零请求；确认后 `POST /api/fitness/sessions/{id}/duplicate`。
 */
export function DuplicateSessionButton({
  session,
  todayLocalDate,
}: {
  session: { id: string; occurredLocalDate: string };
  todayLocalDate: string;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [date, setDate] = useState(todayLocalDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function handleOpen(): void {
    setError("");
    setBusy(false);
    setDate(todayLocalDate);
    dialogRef.current?.showModal();
  }

  function handleClose(): void {
    dialogRef.current?.close();
  }

  async function handleConfirm(): Promise<void> {
    if (busy) {
      return;
    }
    if (date === "") {
      setError("请选择目标日期");
      return;
    }

    setBusy(true);
    setError("");
    const result = await postJson(`/api/fitness/sessions/${session.id}/duplicate`, {
      occurredLocalDate: date,
    });
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      const fieldMessages =
        result.fieldErrors === undefined ? [] : Object.values(result.fieldErrors).flat();
      setError(fieldMessages.length > 0 ? fieldMessages.join("；") : result.message);
      return;
    }

    dialogRef.current?.close();
    router.refresh();
  }

  return (
    <>
      <Button
        variant="ghost"
        onClick={handleOpen}
        aria-label={`复制 ${session.occurredLocalDate} 的训练`}
      >
        复制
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
              复制这次训练到哪天？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              会新建一条训练，动作组与快照原样复制；原训练不变。
            </p>
          </header>

          <label className="block space-y-1">
            <span className="text-ink text-sm font-medium">目标日期</span>
            <Input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              aria-label="复制的目标日期"
            />
          </label>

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
              onClick={() => {
                void handleConfirm();
              }}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? "复制中…" : "确认复制"}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
