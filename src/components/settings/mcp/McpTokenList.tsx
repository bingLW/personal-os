"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { deleteJson } from "@/lib/api/client";
import {
  MCP_TOKEN_STATUS_LABELS,
  type McpTokenListDto,
  type McpTokenStatus,
} from "@/modules/mcp/schemas";

/** 状态徽章 tone 映射：有效=success、过期=warning、撤销=neutral。 */
const STATUS_TONES: Record<McpTokenStatus, "success" | "warning" | "neutral"> = {
  active: "success",
  expired: "warning",
  revoked: "neutral",
};

function formatDate(iso: string | null): string {
  if (iso === null) {
    return "—";
  }
  return iso.slice(0, 10);
}

/**
 * Token 列表 + 撤销确认。
 *
 * 撤销走原生 `<dialog>` 二次确认（模式同 `DeleteCaptureButton`）：
 * 取消零请求；busy 时阻止 Esc / 遮罩关闭；404（已被别处撤销）静默刷新。
 */
export function McpTokenList({
  tokens,
  onRevoked,
}: {
  tokens: McpTokenListDto[] | null;
  onRevoked: () => void;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [revoking, setRevoking] = useState<McpTokenListDto | null>(null);

  function handleOpen(token: McpTokenListDto): void {
    setRevoking(token);
    setDialogError("");
    setBusy(false);
    dialogRef.current?.showModal();
  }

  function handleDialogClose(): void {
    setBusy(false);
    setDialogError("");
    setRevoking(null);
  }

  async function handleConfirm(): Promise<void> {
    if (busy || revoking === null) {
      return;
    }
    setBusy(true);
    setDialogError("");

    const result = await deleteJson(`/api/settings/mcp-tokens/${revoking.id}`);
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      if (result.status === 404 || result.status === 409) {
        // 已被别处撤销或已过期撤销：关窗刷新即可，不算错误。
        dialogRef.current?.close();
        onRevoked();
        return;
      }
      setDialogError(result.message);
      return;
    }

    dialogRef.current?.close();
    onRevoked();
  }

  if (tokens === null) {
    return <p className="text-ink-subtle text-sm">读取中…</p>;
  }

  if (tokens.length === 0) {
    return (
      <EmptyState
        title="还没有 Agent Token"
        description="为每个外部 MCP 客户端创建一个独立的只读 Token；MCP 服务默认关闭，启用开关在部署环境。"
      />
    );
  }

  return (
    <>
      <ul className="space-y-3">
        {tokens.map((token) => (
          <li
            key={token.id}
            className="border-border bg-surface-muted/60 space-y-2 rounded-md border p-3 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink font-medium break-all">{token.name}</span>
              <StatusBadge tone={STATUS_TONES[token.status]}>
                {MCP_TOKEN_STATUS_LABELS[token.status]}
              </StatusBadge>
              {token.status === "active" ? (
                <Button
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => handleOpen(token)}
                >
                  撤销
                </Button>
              ) : null}
            </div>

            <p className="text-ink-subtle font-mono text-xs break-all">{token.tokenPrefix}…</p>

            <div className="text-ink-muted flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span>范围：{token.scopes.join("、") || "—"}</span>
              <span>创建于 {formatDate(token.createdAtIso)}</span>
              <span>
                最近使用 {token.lastUsedAtIso === null ? "从未" : formatDate(token.lastUsedAtIso)}
              </span>
              <span>
                过期时间{token.expiresAtIso === null ? "：永不" : `：${formatDate(token.expiresAtIso)}`}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto w-[min(92vw,30rem)] max-h-[85vh] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current && !busy) {
            dialogRef.current?.close();
          }
        }}
        onCancel={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
        onClose={handleDialogClose}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-ink text-base font-semibold">
              撤销 Token「{revoking?.name}」？
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              撤销后使用该 Token 的 Agent 将<b>立即</b>无法访问任何数据。撤销不可恢复；
              需要恢复访问只能创建新 Token。
            </p>
          </header>

          {dialogError === "" ? null : (
            <p role="alert" className="text-danger text-sm">
              {dialogError}
            </p>
          )}

          <div className="flex justify-end gap-3">
            <Button variant="secondary" disabled={busy} onClick={() => dialogRef.current?.close()}>
              取消
            </Button>
            <Button variant="danger" disabled={busy} onClick={handleConfirm}>
              {busy ? "撤销中…" : "确认撤销"}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
