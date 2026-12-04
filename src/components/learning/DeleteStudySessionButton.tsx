"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { deleteJson } from "@/lib/api/client";

/**
 * 学习记录行内「删除」入口（T28 / 决策 D6：删除必须有二次确认）。
 *
 * - 入口按钮只开对话框，真正的 `DELETE` 只有点「确认删除」才发；
 *   取消 / Esc / 点遮罩三路都是零请求。
 * - 提交中禁止关窗，避免"以为取消了其实删了"。
 * - 删除成功后 `router.refresh()`：目标行的 `totalMinutes` / `studyCount`
 *   由服务端重新聚合，前端不自己减（累计口径只留在服务端）。
 */
export type DeleteStudySessionButtonProps = {
  session: { id: string; occurredLocalDate: string; content: string };
  /** 移动卡片里可以只显示图标式短文案，默认显示「删除」。 */
  className?: string;
};

export function DeleteStudySessionButton({
  session,
  className,
}: DeleteStudySessionButtonProps) {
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

    const result = await deleteJson(`/api/learning/sessions/${session.id}`);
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
      <Button
        variant="ghost"
        className={className}
        onClick={handleOpen}
        title={`删除 ${session.occurredLocalDate} 的学习记录`}
      >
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
              删除这条学习记录？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              删除后无法恢复；所属目标的累计时长与记录数会同步减少。
            </p>
          </header>

          <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt>日期</dt>
            <dd className="text-ink">{session.occurredLocalDate}</dd>
            <dt>内容</dt>
            <dd className="text-ink min-w-0 break-words">{session.content}</dd>
          </dl>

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
