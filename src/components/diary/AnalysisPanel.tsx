"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DiaryReport } from "@/components/diary/DiaryReport";
import { postJsonData } from "@/lib/api/client";
import type {
  DiaryAnalysisPreviewDto,
  DiaryAnalysisResultDto,
  DiaryAnalysisRunDto,
} from "@/modules/diary/dto";
import {
  DIARY_ANALYSIS_TYPES,
  DIARY_ANALYSIS_TYPE_LABELS,
  type DiaryAnalysisType,
} from "@/modules/diary/enums";

type AnalysisPanelProps = {
  aiEnabled: boolean;
  today: string;
};

type GenerateResponse = { run: DiaryAnalysisRunDto; droppedRefs: number; droppedItems: number };

const inputClass =
  "border-border bg-surface text-ink focus-visible:outline-accent min-h-11 rounded-md border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * 受控 AI 分析面板。
 *
 * 两段式：先预览（展示将发送的统计与该 hash），再确认生成。
 * 任一表单字段改动都会作废旧预览，强制重新预览，避免 hash 不一致。
 */
export function AnalysisPanel({ aiEnabled, today }: AnalysisPanelProps) {
  const [analysisType, setAnalysisType] = useState<DiaryAnalysisType>("DAILY");
  const [periodStart, setPeriodStart] = useState(today);
  const [periodEnd, setPeriodEnd] = useState(today);
  const [includePersonalOSContext, setIncludePersonalOSContext] = useState(true);
  const [includeBodyMetrics, setIncludeBodyMetrics] = useState(false);
  const [includeReviewText, setIncludeReviewText] = useState(false);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"preview" | "generate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<DiaryAnalysisPreviewDto | null>(null);
  const [report, setReport] = useState<DiaryAnalysisResultDto | null>(null);

  function resetPreview(): void {
    setPreview(null);
    setReport(null);
    setError(null);
  }

  function changeType(next: DiaryAnalysisType): void {
    setAnalysisType(next);
    if (next === "DAILY") {
      setPeriodEnd(periodStart);
    }
    resetPreview();
  }

  function changeStart(next: string): void {
    setPeriodStart(next);
    if (analysisType === "DAILY") {
      setPeriodEnd(next);
    }
    resetPreview();
  }

  function buildInput() {
    return {
      analysisType,
      periodStart,
      periodEnd: analysisType === "DAILY" ? periodStart : periodEnd,
      includePersonalOSContext,
      includeBodyMetrics,
      includeReviewText,
      question: analysisType === "QUESTION" ? question.trim() : null,
    };
  }

  async function runPreview(): Promise<void> {
    setBusy("preview");
    setError(null);
    setReport(null);
    const result = await postJsonData<DiaryAnalysisPreviewDto>(
      "/api/diary/analysis/preview",
      buildInput(),
    );
    setBusy(null);
    if (!result.ok) {
      setPreview(null);
      setError(result.message);
      return;
    }
    setPreview(result.data);
  }

  async function runGenerate(): Promise<void> {
    if (preview === null) {
      return;
    }
    setBusy("generate");
    setError(null);
    const result = await postJsonData<GenerateResponse>("/api/diary/analysis/generate", {
      ...buildInput(),
      contextHash: preview.contextHash,
      confirm: true,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setReport(result.data.run.result);
  }

  return (
    <Card
      title="AI 日记分析"
      description="先生成预览确认将发送的统计，再确认调用模型。AI 只读数据，不会修改任何记录。"
    >
      {!aiEnabled ? (
        <p className="bg-surface-muted text-ink-muted mb-4 rounded-md px-3 py-2 text-sm leading-relaxed">
          日记 AI 分析未启用：需同时开启 AI_ENABLED 与 DIARY_AI_ENABLED，并配置服务端模型。
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-ink-muted block text-xs">分析类型</span>
          <select
            className={`${inputClass} w-full`}
            value={analysisType}
            onChange={(event) => changeType(event.target.value as DiaryAnalysisType)}
          >
            {DIARY_ANALYSIS_TYPES.map((type) => (
              <option key={type} value={type}>
                {DIARY_ANALYSIS_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-ink-muted block text-xs">开始日期</span>
            <input
              type="date"
              className={`${inputClass} w-full`}
              value={periodStart}
              onChange={(event) => changeStart(event.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-ink-muted block text-xs">结束日期</span>
            <input
              type="date"
              className={`${inputClass} w-full`}
              value={analysisType === "DAILY" ? periodStart : periodEnd}
              disabled={analysisType === "DAILY"}
              onChange={(event) => {
                setPeriodEnd(event.target.value);
                resetPreview();
              }}
            />
          </label>
        </div>
      </div>

      <div className="mt-3 space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includePersonalOSContext}
            onChange={(event) => {
              setIncludePersonalOSContext(event.target.checked);
              resetPreview();
            }}
          />
          <span>纳入工作 / 学习 / 健身 / 复盘事实</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeBodyMetrics}
            disabled={!includePersonalOSContext}
            onChange={(event) => {
              setIncludeBodyMetrics(event.target.checked);
              resetPreview();
            }}
          />
          <span>纳入身体指标（默认不发送）</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeReviewText}
            disabled={!includePersonalOSContext}
            onChange={(event) => {
              setIncludeReviewText(event.target.checked);
              resetPreview();
            }}
          />
          <span>纳入复盘正文（默认不发送）</span>
        </label>
      </div>

      {analysisType === "QUESTION" ? (
        <label className="mt-3 block space-y-1 text-sm">
          <span className="text-ink-muted block text-xs">想问的问题</span>
          <textarea
            className="border-border bg-surface text-ink focus-visible:outline-accent min-h-24 w-full rounded-md border px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
            value={question}
            maxLength={200}
            onChange={(event) => {
              setQuestion(event.target.value);
              resetPreview();
            }}
          />
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={runPreview} disabled={busy !== null || !aiEnabled}>
          {busy === "preview" ? "生成预览中…" : "生成预览"}
        </Button>
        <Button
          variant="primary"
          onClick={runGenerate}
          disabled={busy !== null || !aiEnabled || preview === null}
        >
          {busy === "generate" ? "生成中…" : "确认生成报告"}
        </Button>
      </div>

      {error === null ? null : (
        <p role="alert" className="text-danger mt-3 text-sm leading-relaxed">
          {error}
        </p>
      )}

      {preview === null ? null : (
        <div className="border-border bg-surface-muted/40 mt-4 space-y-1 rounded-md border px-3 py-2 text-xs leading-relaxed">
          <p className="text-ink-muted">
            将发送：日记 {preview.counts.memos} 条、工作 {preview.counts.work} 条、学习{" "}
            {preview.counts.learning} 条、健身 {preview.counts.fitness} 条、复盘 {preview.counts.reviews} 条。
          </p>
          <p className="text-ink-subtle">
            省略 {preview.omittedCount} 条；{preview.wasTruncated ? "已截断" : "未截断"}；脱敏{" "}
            {preview.maskedCount} 处；上下文 hash {preview.contextHash.slice(0, 12)}…
          </p>
          {preview.excluded.map((item) => (
            <p key={item} className="text-ink-subtle">
              {item}
            </p>
          ))}
          {preview.warnings.map((item) => (
            <p key={item} className="text-ink-subtle">
              {item}
            </p>
          ))}
        </div>
      )}

      {report === null ? null : (
        <div className="border-border mt-5 border-t pt-5">
          <DiaryReport result={report} />
        </div>
      )}
    </Card>
  );
}
