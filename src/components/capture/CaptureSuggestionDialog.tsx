"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { patchJson, postJsonData } from "@/lib/api/client";
import type { AiPreviewResponse, CaptureSuggestionResponse } from "@/modules/ai/dto";
import type { CaptureSuggestionDto } from "@/modules/ai/schemas";
import type { CaptureDomain } from "@/modules/work/enums";
import { CAPTURE_DOMAIN_LABELS } from "@/modules/work/enums";

/**
 * 收件箱「AI 分类建议」对话框（Phase 4 / T42）。
 *
 * 流程固定为：预览将发送的脱敏上下文 → 生成 → 用户点「采用」才 PATCH 记录。
 * 生成本身只写 `suggestionJson`，不改 `domain` / `projectId` / `status`（G6、G7）。
 */

const CONFIDENCE_LABELS: Record<CaptureSuggestionDto["confidence"], string> = {
  low: "低",
  medium: "中",
  high: "高",
};

export type SuggestibleCapture = {
  id: string;
  rawText: string;
  domain: CaptureDomain;
  suggestion: CaptureSuggestionDto | null;
};

export function CaptureSuggestionDialog({
  capture,
  projects,
}: {
  capture: SuggestibleCapture;
  projects: readonly { id: string; label: string }[];
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [preview, setPreview] = useState<AiPreviewResponse | null>(null);
  const [suggestion, setSuggestion] = useState<CaptureSuggestionDto | null>(capture.suggestion);
  const [busy, setBusy] = useState<"preview" | "generate" | "adopt" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const projectName = (id: string | null): string =>
    id === null ? "—" : (projects.find((project) => project.id === id)?.label ?? id);

  async function loadPreview(): Promise<void> {
    setBusy("preview");
    setError("");
    const result = await postJsonData<AiPreviewResponse>("/api/ai/preview", {
      purpose: "capture-classify",
      captureId: capture.id,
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
    setPreview(result.data ?? null);
  }

  function handleOpen(): void {
    setError("");
    setMessage("");
    setPreview(null);
    dialogRef.current?.showModal();
    void loadPreview();
  }

  async function handleGenerate(): Promise<void> {
    if (busy !== null || preview === null) {
      return;
    }
    setBusy("generate");
    setError("");
    setMessage("");
    const result = await postJsonData<CaptureSuggestionResponse>("/api/ai/generate", {
      purpose: "capture-classify",
      captureId: capture.id,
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
    setSuggestion(result.data.suggestion);
    setMessage("已生成建议（尚未修改记录）。");
    router.refresh();
  }

  async function handleAdopt(): Promise<void> {
    if (suggestion === null || busy !== null) {
      return;
    }
    const domainChanged = suggestion.suggestedDomain !== capture.domain;
    const projectChanged =
      suggestion.suggestedProjectId !== null && suggestion.suggestedProjectId !== undefined;
    if (!domainChanged && !projectChanged && suggestion.suggestedEntryType === null) {
      setMessage("这条建议没有可写入的字段。");
      return;
    }
    if (
      !window.confirm(
        "采用建议会把这几个字段写入当前记录（原文不变）。确认采用？",
      )
    ) {
      return;
    }

    setBusy("adopt");
    setError("");
    const result = await patchJson(`/api/captures/${capture.id}`, {
      domain: suggestion.suggestedDomain,
      ...(suggestion.suggestedEntryType === null
        ? {}
        : { entryType: suggestion.suggestedEntryType }),
      ...(suggestion.suggestedProjectId === null
        ? {}
        : { projectId: suggestion.suggestedProjectId }),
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
    dialogRef.current?.close();
    router.refresh();
  }

  return (
    <>
      <Button variant="secondary" onClick={handleOpen} data-testid={`ai-suggest-${capture.id}`}>
        AI 建议
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="bg-surface text-ink w-[min(92vw,42rem)] rounded-lg p-0 backdrop:bg-black/40"
        onClose={() => {
          setBusy(null);
          setError("");
          setMessage("");
          setPreview(null);
        }}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-lg font-semibold">
              AI 分类建议
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              建议只是参考，未确认前不会改变记录的领域、项目或状态。
            </p>
          </header>

          <p className="text-ink-muted bg-surface-muted max-h-28 overflow-y-auto rounded-md p-3 text-sm whitespace-pre-wrap break-words">
            {capture.rawText}
          </p>

          <details className="border-border rounded-md border p-3">
            <summary className="text-ink cursor-pointer text-sm font-medium">
              将发送给 AI 的内容（已脱敏）
            </summary>
            {preview === null ? (
              <p className="text-ink-subtle mt-2 text-sm">
                {busy === "preview" ? "加载中…" : "尚未加载，可点下方「重新预览」。"}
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

          {suggestion === null ? (
            <p className="text-ink-subtle text-sm">还没有建议。</p>
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-ink-subtle">领域</dt>
                <dd className="text-ink">
                  {CAPTURE_DOMAIN_LABELS[suggestion.suggestedDomain] ?? suggestion.suggestedDomain}
                  {suggestion.suggestedDomain === capture.domain ? "（与当前一致）" : ""}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">入口类型</dt>
                <dd className="text-ink">{suggestion.suggestedEntryType ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-ink-subtle">项目</dt>
                <dd className="text-ink break-words">
                  {projectName(suggestion.suggestedProjectId)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">置信度</dt>
                <dd className="text-ink">{CONFIDENCE_LABELS[suggestion.confidence]}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-ink-subtle">理由</dt>
                <dd className="text-ink break-words">{suggestion.rationale}</dd>
              </div>
            </dl>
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
              {busy === "generate" ? "生成中…" : suggestion === null ? "生成建议" : "重新生成"}
            </Button>
            <Button
              variant="secondary"
              onClick={handleAdopt}
              disabled={busy !== null || suggestion === null}
              aria-busy={busy === "adopt"}
            >
              {busy === "adopt" ? "采用中…" : "采用建议"}
            </Button>
            <Button variant="ghost" onClick={loadPreview} disabled={busy !== null}>
              重新预览
            </Button>
            <Button
              variant="ghost"
              onClick={() => dialogRef.current?.close()}
              disabled={busy === "adopt"}
            >
              关闭
            </Button>
          </div>

          <p className="text-ink-subtle text-xs leading-relaxed">
            AI 建议可能出错；采用后仍可在收件箱重新编辑。原文不会因生成或采用被改写。
          </p>
        </div>
      </dialog>
    </>
  );
}
