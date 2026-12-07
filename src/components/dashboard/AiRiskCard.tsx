"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { postJsonData } from "@/lib/api/client";
import type { AiPreviewResponse, RiskPromptsResponse } from "@/modules/ai/dto";
import type { RiskSeverity } from "@/modules/ai/schemas";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";

/**
 * 首页「AI 风险提示」卡片（Phase 4 / T44）。
 *
 * 输入是服务端确定性查询出的事实清单；模型条目必须引用事实 id（服务端校验）。
 * 只展示，不落库，也不创建/修改任何任务、RAID 或里程碑。
 */

const SEVERITY_LABELS: Record<RiskSeverity, string> = {
  low: "低",
  medium: "中",
  high: "高",
};

const SEVERITY_TONES: Record<RiskSeverity, StatusTone> = {
  low: "neutral",
  medium: "warning",
  high: "danger",
};

export function AiRiskCard() {
  const router = useRouter();
  const [preview, setPreview] = useState<AiPreviewResponse | null>(null);
  const [result, setResult] = useState<RiskPromptsResponse | null>(null);
  const [busy, setBusy] = useState<"preview" | "generate" | null>(null);
  const [error, setError] = useState("");

  async function loadPreview(): Promise<void> {
    setBusy("preview");
    setError("");
    const response = await postJsonData<AiPreviewResponse>("/api/ai/preview", {
      purpose: "risk-prompts",
    });
    setBusy(null);
    if (!response.ok) {
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      setError(response.message);
      return;
    }
    setPreview(response.data);
  }

  async function handleGenerate(): Promise<void> {
    if (preview === null || busy !== null) {
      return;
    }
    setBusy("generate");
    setError("");
    const response = await postJsonData<RiskPromptsResponse>("/api/ai/generate", {
      purpose: "risk-prompts",
      contextHash: preview.contextHash,
      confirm: true,
    });
    setBusy(null);
    if (!response.ok) {
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (response.status === 409) {
        setError("上下文已变化，正在重新加载事实。");
        void loadPreview();
        return;
      }
      setError(response.message);
      return;
    }
    setResult(response.data);
  }

  return (
    <div className="space-y-3">
      <p className="text-ink-muted text-sm leading-relaxed">
        AI 分析意见，不是系统事实。输入只有未关闭 RAID、逾期任务与到期里程碑，不含快速记录与工作日志正文。
      </p>

      <details className="border-border rounded-md border p-3">
        <summary className="text-ink cursor-pointer text-sm font-medium">
          将发送给 AI 的事实（已脱敏）
        </summary>
        {preview === null ? (
          <p className="text-ink-subtle mt-2 text-sm">
            {busy === "preview" ? "加载中…" : "尚未加载，点「查看事实」。"}
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            <p className="text-ink-subtle text-xs">
              脱敏替换 {preview.maskedCount} 处；模型：{preview.model}。
            </p>
            <pre className="bg-surface-muted max-h-56 overflow-auto rounded p-2 text-xs">
              {JSON.stringify(preview.context, null, 2)}
            </pre>
          </div>
        )}
      </details>

      {result === null ? null : (
        <div className="space-y-2">
          <p className="text-ink-subtle text-xs">
            基于 {result.factCount} 条事实生成；未通过事实校验而丢弃 {result.dropped} 条。
          </p>
          {result.risks.length === 0 ? (
            <p className="text-ink-muted text-sm">AI 没有给出风险提示。</p>
          ) : (
            <ul className="divide-border divide-y">
              {result.risks.map((risk, index) => (
                <li key={`${risk.title}-${index}`} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={SEVERITY_TONES[risk.severity]}>
                      {SEVERITY_LABELS[risk.severity]}
                    </StatusBadge>
                    <span className="text-ink text-sm font-medium break-words">{risk.title}</span>
                  </div>
                  <p className="text-ink-muted text-sm break-words">{risk.detail}</p>
                  <p className="text-ink-subtle text-xs break-words">
                    关联事实：{risk.factRefs.join("、")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error === "" ? null : (
        <p role="alert" className="text-danger text-sm break-words">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={loadPreview} disabled={busy !== null}>
          {busy === "preview" ? "加载中…" : "查看事实"}
        </Button>
        <Button
          onClick={handleGenerate}
          disabled={busy !== null || preview === null}
          aria-busy={busy === "generate"}
        >
          {busy === "generate" ? "生成中…" : result === null ? "生成风险提示" : "重新生成"}
        </Button>
      </div>
    </div>
  );
}
