"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

/**
 * 创建成功后的一次性明文展示。
 *
 * 硬约定（PRD §9.3）：
 * - 完整 Token 只在本组件出现；「我已保存」确认后父组件把它从内存清除，永不可再见；
 * - 复制按钮使用 `navigator.clipboard`（失败给出手动复制的兜底提示）；
 * - 不提供「稍后再看」——关闭即承认已保存，这是有意的安全设计。
 */
export function McpTokenSecretReveal({
  name,
  secret,
  onConfirmed,
}: {
  name: string;
  secret: string;
  onConfirmed: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  async function handleCopy(): Promise<void> {
    setCopyError("");
    setCopied(false);
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopyError("复制失败，请手动选中上方文本复制。");
    }
  }

  return (
    <div
      role="alert"
      className="border-warning bg-warning-soft space-y-4 rounded-md border p-4"
    >
      <div className="space-y-1">
        <p className="text-ink font-medium">Token「{name}」已创建</p>
        <p className="text-ink-muted text-sm leading-relaxed">
          这是 Token 的<b>唯一一次</b>完整展示。关闭后无法再次查看，请立即保存到 Agent 客户端
          的配置中。数据库只保存摘要，丢失只能撤销后重建。
        </p>
      </div>

      <p className="border-border bg-surface text-ink max-w-full overflow-x-auto rounded-md border p-3 font-mono text-sm break-all">
        {secret}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={handleCopy}>
          复制
        </Button>
        {copied ? (
          <span role="status" className="text-success text-sm">
            已复制到剪贴板
          </span>
        ) : null}
        {copyError === "" ? null : (
          <span role="alert" className="text-danger text-sm">
            {copyError}
          </span>
        )}
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={() => setAcknowledged((value) => !value)}
          className="size-4"
        />
        <span className="text-ink">我已把 Token 保存到安全的地方</span>
      </label>

      <Button variant="primary" disabled={!acknowledged} onClick={onConfirmed}>
        关闭并返回
      </Button>
    </div>
  );
}
