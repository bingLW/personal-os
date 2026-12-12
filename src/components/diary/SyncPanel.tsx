"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { postJsonData } from "@/lib/api/client";
import type { DiaryConnectionTestDto, DiarySyncResultDto } from "@/modules/diary/dto";

type SyncPanelProps = {
  syncEnabled: boolean;
  configured: boolean;
  memoCount: number;
};

type ClearResult = { memos: number; analyses: number; events: number };

/** 同步设置：连接测试、增量/全量同步、导出、清空镜像（双重确认）。 */
export function SyncPanel({ syncEnabled, configured, memoCount }: SyncPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [lastSync, setLastSync] = useState<DiarySyncResultDto | null>(null);

  async function runConnectionTest(): Promise<void> {
    setBusy("test");
    setMessage(null);
    const result = await postJsonData<DiaryConnectionTestDto>("/api/diary/connection/test", {});
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    setMessage({
      tone: result.data.connected ? "ok" : "error",
      text:
        result.data.connected
          ? `连接成功：${result.data.accountLabel ?? "令牌有效"}`
          : result.data.message,
    });
  }

  async function runSync(mode: "incremental" | "full"): Promise<void> {
    if (mode === "full" && memoCount > 0) {
      const confirmed = window.confirm(
        `全量同步会重新扫描 Memos 全部记录（当前本地 ${memoCount} 条）。确定继续？`,
      );
      if (!confirmed) {
        return;
      }
    }
    setBusy(mode);
    setMessage(null);
    const payload = mode === "full" ? { mode, confirmFullSync: true } : { mode };
    const result = await postJsonData<DiarySyncResultDto>("/api/diary/sync", payload);
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    setLastSync(result.data);
    setMessage({
      tone: result.data.complete ? "ok" : "error",
      text: result.data.complete
        ? `同步完成：新增 ${result.data.created}，更新 ${result.data.updated}，删除 ${result.data.tombstoned}。`
        : `同步未完整：失败 ${result.data.failed} 条，已保留现有镜像。`,
    });
  }

  async function clearMirror(): Promise<void> {
    const confirmed = window.confirm(
      "清空本地镜像会删除所有本地日记副本与分析记录（Memos 原文不受影响）。确定继续？",
    );
    if (!confirmed) {
      return;
    }
    const typed = window.prompt('请输入「清空镜像」四个字确认：');
    if (typed !== "清空镜像") {
      return;
    }
    setBusy("clear");
    setMessage(null);
    const result = await postJsonData<ClearResult>("/api/diary/mirror/clear", { confirm: true });
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.message });
      return;
    }
    setLastSync(null);
    setMessage({
      tone: "ok",
      text: `已清空本地镜像：日记 ${result.data.memos} 条、分析 ${result.data.analyses} 条、事件 ${result.data.events} 条。`,
    });
  }

  return (
    <Card
      title="同步与导出"
      description="Memos 是日记原文的唯一写入来源；这里只维护只读镜像。"
    >
      {!syncEnabled || !configured ? (
        <p className="bg-surface-muted text-ink-muted mb-4 rounded-md px-3 py-2 text-sm leading-relaxed">
          {!syncEnabled
            ? "同步未启用：请在服务端设置 MEMOS_SYNC_ENABLED=true。"
            : "Memos 配置不完整：请检查 MEMOS_BASE_URL 与 MEMOS_PAT。"}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={runConnectionTest} disabled={busy !== null}>
          {busy === "test" ? "测试中…" : "测试连接"}
        </Button>
        <Button onClick={() => runSync("incremental")} disabled={busy !== null || !syncEnabled}>
          {busy === "incremental" ? "同步中…" : "增量同步"}
        </Button>
        <Button variant="secondary" onClick={() => runSync("full")} disabled={busy !== null || !syncEnabled}>
          {busy === "full" ? "全量同步中…" : "全量同步"}
        </Button>
        <a
          href="/api/diary/export?format=md"
          className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
        >
          导出 Markdown ZIP
        </a>
        <a
          href="/api/diary/export?format=jsonl"
          className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
        >
          导出 JSONL
        </a>
        <Button variant="ghost" onClick={clearMirror} disabled={busy !== null}>
          {busy === "clear" ? "清空中…" : "清空本地镜像"}
        </Button>
      </div>

      {message === null ? null : (
        <p
          role="status"
          className={
            message.tone === "ok"
              ? "text-ink-muted mt-3 text-sm leading-relaxed"
              : "text-danger mt-3 text-sm leading-relaxed"
          }
        >
          {message.text}
        </p>
      )}

      {lastSync === null ? null : (
        <dl className="text-ink-subtle mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
          <div>
            <dt>新增</dt>
            <dd className="text-ink tabular-nums">{lastSync.created}</dd>
          </div>
          <div>
            <dt>更新</dt>
            <dd className="text-ink tabular-nums">{lastSync.updated}</dd>
          </div>
          <div>
            <dt>无变化</dt>
            <dd className="text-ink tabular-nums">{lastSync.unchanged}</dd>
          </div>
          <div>
            <dt>标记删除</dt>
            <dd className="text-ink tabular-nums">{lastSync.tombstoned}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}
