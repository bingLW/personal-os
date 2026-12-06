"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import {
  IMPORT_TABLE_LABELS,
  IMPORT_TABLE_ORDER,
  MAX_IMPORT_BYTES,
} from "@/modules/import/schema";
import type { ImportApplyResult, ImportPreview } from "@/modules/import/types";

type Envelope<T> = { data?: T; message?: string };

/**
 * 设置页「数据导入」。
 *
 * 两道闸：预览通过 + 业务库为空，才允许打开二次确认；
 * 请求体直接发原始 JSON，不经 `postJson`，避免二次转义。
 */
export function ImportPanel() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fileId = useId();
  const [fileName, setFileName] = useState("");
  const [payloadText, setPayloadText] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportApplyResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [dialogError, setDialogError] = useState("");

  async function handleFile(file: File | null): Promise<void> {
    setError("");
    setPreview(null);
    setResult(null);
    if (file === null) {
      setFileName("");
      setPayloadText(null);
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setFileName(file.name);
      setPayloadText(null);
      setError("文件超过 10 MB，无法导入。");
      return;
    }
    setFileName(file.name);
    try {
      setPayloadText(await file.text());
    } catch {
      setPayloadText(null);
      setError("读取文件失败。");
    }
  }

  async function handlePreview(): Promise<void> {
    if (payloadText === null || busy) {
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/import/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payloadText,
        credentials: "same-origin",
      });
      if (response.status === 401) {
        router.replace("/login");
        router.refresh();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as Envelope<ImportPreview>;
      if (!response.ok || payload.data === undefined) {
        setError(payload.message ?? "预览失败，请检查文件。");
        return;
      }
      setPreview(payload.data);
    } catch {
      setError("网络异常，预览失败。");
    } finally {
      setBusy(false);
    }
  }

  function openDialog(): void {
    setDialogError("");
    dialogRef.current?.showModal();
  }

  function closeDialog(): void {
    if (applying) {
      return;
    }
    dialogRef.current?.close();
  }

  async function handleApply(): Promise<void> {
    if (payloadText === null || applying) {
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(payloadText);
    } catch {
      setDialogError("文件不是合法 JSON。");
      return;
    }

    setApplying(true);
    setDialogError("");
    try {
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload, confirm: true }),
        credentials: "same-origin",
      });
      if (response.status === 401) {
        dialogRef.current?.close();
        router.replace("/login");
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as Envelope<ImportApplyResult>;
      if (!response.ok || body.data === undefined) {
        setDialogError(body.message ?? "导入失败，数据未写入。");
        return;
      }
      dialogRef.current?.close();
      setResult(body.data);
      setPreview(null);
      router.refresh();
    } catch {
      setDialogError("网络异常，导入失败，数据未写入。");
    } finally {
      setApplying(false);
    }
  }

  const canApply =
    preview !== null &&
    preview.valid &&
    preview.existing.totalBusinessRows === 0 &&
    result === null &&
    payloadText !== null;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor={fileId} className="text-ink block text-sm font-medium">
          选择 JSON 备份文件（≤10 MB）
        </label>
        <input
          id={fileId}
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            void handleFile(event.target.files?.[0] ?? null);
          }}
          className="border-border bg-surface text-ink file:bg-surface-muted block w-full rounded-md border px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:px-3 file:py-2"
        />
        {fileName === "" ? null : (
          <p className="text-ink-subtle text-xs">已选择：{fileName}</p>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            void handlePreview();
          }}
          disabled={payloadText === null || busy}
          aria-busy={busy}
        >
          {busy ? <Spinner label="正在预览" /> : null}
          {busy ? "预览中…" : "预览"}
        </Button>
        <Button onClick={openDialog} disabled={!canApply}>
          确认导入
        </Button>
      </div>

      {error === "" ? null : (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}

      {preview === null ? null : (
        <section aria-label="导入预览" className="border-border rounded-md border p-3">
          <p className="text-ink text-sm font-medium">
            {preview.valid ? "校验通过" : "校验未通过"}
          </p>
          <p className="text-ink-muted mt-1 text-xs">
            目标库现有业务数据 {preview.existing.totalBusinessRows} 行；
            {preview.existing.totalBusinessRows === 0
              ? "可以导入。"
              : "仅支持导入到空库，请先备份并清空数据。"}
          </p>

          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
            {IMPORT_TABLE_ORDER.map((table) => (
              <div key={table} className="flex justify-between gap-2">
                <dt className="text-ink-muted">{IMPORT_TABLE_LABELS[table]}</dt>
                <dd className="text-ink font-medium">{preview.counts[table] ?? 0}</dd>
              </div>
            ))}
          </dl>

          {preview.warnings.length === 0 ? null : (
            <ul className="text-ink-muted mt-2 list-disc pl-5 text-xs">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}

          {preview.errors.length === 0 ? null : (
            <ul role="alert" className="text-danger mt-2 space-y-1 text-xs">
              {preview.errors.map((issue) => (
                <li key={`${issue.path}:${issue.message}`}>
                  {issue.path}：{issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {result === null ? null : (
        <p role="status" className="text-success text-sm font-medium">
          导入完成，共写入 {result.total} 行。页面数据已刷新。
        </p>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto max-h-[85vh] w-[min(92vw,32rem)] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeDialog();
          }
        }}
        onCancel={(event) => {
          if (applying) {
            event.preventDefault();
          }
        }}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-ink text-base font-semibold">
              确认导入？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              导入会写入当前空数据库，无法撤销。建议先下载 JSON 备份。
            </p>
          </header>

          {dialogError === "" ? null : (
            <p role="alert" className="text-danger text-sm">
              {dialogError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={closeDialog} disabled={applying}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void handleApply();
              }}
              disabled={applying}
              aria-busy={applying}
            >
              {applying ? <Spinner label="正在导入" /> : null}
              {applying ? "导入中…" : "确认导入"}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
