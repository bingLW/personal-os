"use client";

import { useEffect, useState } from "react";
import { getJson } from "@/lib/api/client";
import type { AiStatus } from "@/server/ai/config";

/**
 * 设置页 AI 状态卡（Phase 4 / G1、G2）。
 *
 * 只展示状态：不提供 Key 输入框（Key 只来自服务端环境变量），也不显示完整地址。
 */
export function AiStatusCard() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void getJson<AiStatus>("/api/ai/status").then((result) => {
      if (cancelled) {
        return;
      }
      if (result.ok && result.data !== undefined) {
        setStatus(result.data);
      } else {
        setError(result.ok ? "读取状态失败" : result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error !== "") {
    return (
      <p role="alert" className="text-danger text-sm">
        {error}
      </p>
    );
  }
  if (status === null) {
    return <p className="text-ink-subtle text-sm">读取中…</p>;
  }

  const headline = status.ready
    ? "已启用并完成配置"
    : status.reason === "disabled"
      ? "未启用（AI_ENABLED=false）"
      : status.reason === "unconfigured"
        ? "已开启，但配置不完整"
        : "配置不合法";

  return (
    <div className="space-y-3 text-sm">
      <p className="text-ink font-medium">{headline}</p>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <dt className="text-ink-subtle">模型</dt>
          <dd className="text-ink break-words">{status.model ?? "—"}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-ink-subtle">服务地址</dt>
          <dd className="text-ink break-words">{status.baseUrlHost ?? "—"}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-ink-subtle">超时</dt>
          <dd className="text-ink">{status.timeoutMs === null ? "—" : `${status.timeoutMs} ms`}</dd>
        </div>
        <div className="space-y-1">
          <dt className="text-ink-subtle">Key</dt>
          <dd className="text-ink">{status.ready ? "已在服务端配置（不显示）" : "未配置"}</dd>
        </div>
      </dl>

      {status.missing.length > 0 ? (
        <p className="text-warning text-sm">缺少环境变量：{status.missing.join("、")}</p>
      ) : null}
      {status.message !== null ? <p className="text-danger text-sm">{status.message}</p> : null}

      <p className="text-ink-subtle text-xs leading-relaxed">
        AI 默认关闭。启用后每次生成前都会先展示将发送的脱敏上下文；Key 只存在于服务端环境变量，
        不会写入数据库、页面或导出文件。未启用时快速记录、复盘、备份等功能不受影响。
      </p>
    </div>
  );
}
