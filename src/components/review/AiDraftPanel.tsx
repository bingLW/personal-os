"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { postJsonData } from "@/lib/api/client";
import type { AiPreviewResponse, ReviewDraftResponse } from "@/modules/ai/dto";

/**
 * 复盘页「AI 草稿（未确认）」面板（Phase 4 / T43）。
 *
 * 草稿只写入 `aiDraft`；用户点「用作我的记录」仅是**填入编辑框**，
 * 真正保存仍走既有表单提交（服务端只收用户文本，G6 / G7）。
 */

type PanelTarget =
  | { purpose: "daily-review-draft"; localDate: string }
  | { purpose: "weekly-review-draft"; weekStartLocalDate: string };

export function AiDraftPanel({
  target,
  initialDraft,
  onUse,
  useLabel,
}: {
  target: PanelTarget;
  initialDraft: string | null;
  onUse: (text: string) => void;
  useLabel: string;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState<AiPreviewResponse | null>(null);
  const [draft, setDraft] = useState<string | null>(initialDraft);
  const [busy, setBusy] = useState<"preview" | "generate" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadPreview(): Promise<void> {
    setBusy("preview");
    setError("");
    const { purpose, ...rest } = target;
    const result = await postJsonData<AiPreviewResponse>("/api/ai/preview", {
      purpose,
      ...rest,
    });
    setBusy(null);
    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      setError(result.message);
      return;
    }
    setPreview(result.data);
  }

  async function handleGenerate(): Promise<void> {
    if (busy !== null || preview === null) {
      return;
    }
    setBusy("generate");
    setError("");
    setMessage("");
    const { purpose, ...rest } = target;
    const result = await postJsonData<ReviewDraftResponse>("/api/ai/generate", {
      purpose,
      ...rest,
      contextHash: preview.contextHash,
      confirm: true,
    });
    setBusy(null);
    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      if (result.status === 409) {
        setError("上下文已变化，正在重新加载预览。");
        void loadPreview();
        return;
      }
      setError(result.message);
      return;
    }
    setDraft(result.data.aiDraft);
    setMessage("已生成草稿（尚未写入你的记录）。");
    router.refresh();
  }

  return (
    <section className="border-border bg-surface-muted/40 space-y-3 rounded-lg border p-4">
      <header className="space-y-1">
        <h3 className="text-ink text-sm font-semibold">AI 草稿（未确认）</h3>
        <p className="text-ink-muted text-xs leading-relaxed">
          仅基于本页事实与你已写内容生成；不会自动保存为你的记录，事实统计也不会被改写。
        </p>
      </header>

      <details className="border-border bg-surface rounded-md border p-3">
        <summary className="text-ink cursor-pointer text-sm font-medium">
          将发送给 AI 的内容（已脱敏）
        </summary>
        {preview === null ? (
          <p className="text-ink-subtle mt-2 text-sm">
            {busy === "preview" ? "加载中…" : "尚未加载，可点「重新预览」。"}
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            <p className="text-ink-subtle text-xs">
              脱敏替换 {preview.maskedCount} 处；模型：{preview.model}；不发送：
              {preview.excluded.slice(0, 4).join("、")} 等。
            </p>
            <pre className="bg-surface-muted max-h-56 overflow-auto rounded p-2 text-xs">
              {JSON.stringify(preview.context, null, 2)}
            </pre>
          </div>
        )}
      </details>

      {draft === null ? (
        <p className="text-ink-subtle text-sm">还没有 AI 草稿。</p>
      ) : (
        <div className="space-y-1">
          <p className="text-ink-subtle text-xs">
            草稿可能已过期：事实变化后请重新生成，并核对每一条内容。
          </p>
          <pre className="bg-surface text-ink max-h-72 overflow-auto rounded-md p-3 text-sm whitespace-pre-wrap break-words">
            {draft}
          </pre>
        </div>
      )}

      {message === "" ? null : (
        <p role="status" className="text-success text-sm">
          {message}
        </p>
      )}
      {error === "" ? null : (
        <p role="alert" className="text-danger text-sm break-words">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={handleGenerate}
          disabled={busy !== null || preview === null}
          aria-busy={busy === "generate"}
        >
          {busy === "generate" ? "生成中…" : draft === null ? "生成草稿" : "重新生成"}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            if (draft === null) {
              return;
            }
            onUse(draft);
            setMessage(`已填入「${useLabel}」，确认后可保存。`);
          }}
          disabled={draft === null}
        >
          用作我的记录
        </Button>
        <Button variant="ghost" onClick={loadPreview} disabled={busy !== null}>
          重新预览
        </Button>
      </div>
    </section>
  );
}
