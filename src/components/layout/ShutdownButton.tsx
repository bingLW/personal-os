"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { postJson } from "@/lib/api/client";

type Phase = "idle" | "busy" | "done";

/**
 * 顶栏「关闭系统」入口。
 *
 * 关闭的是**本地 Next.js 服务进程**，不是浏览器标签页：
 * - 二次确认；取消 / Esc / 点遮罩零请求；
 * - 请求成功（202）后服务会延迟退出，对话框转为“系统正在关闭”并给出重启命令；
 * - 请求在途时禁止关闭对话框，避免“以为取消了其实已经关了”。
 *
 * Docker 的 `restart: unless-stopped` 会在退出后自动拉起容器，
 * 因此提示里明确要求容器部署改用宿主机 `docker compose stop`。
 */
export function ShutdownButton() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");

  function handleOpen(): void {
    setPhase("idle");
    setError("");
    dialogRef.current?.showModal();
  }

  function handleClose(): void {
    if (phase === "busy") {
      return;
    }
    dialogRef.current?.close();
  }

  function handleDialogClose(): void {
    // 成功后服务已准备退出；重置状态，避免重开时残留“已关闭”
    setPhase("idle");
    setError("");
  }

  async function handleConfirm(): Promise<void> {
    if (phase === "busy") {
      return;
    }
    setPhase("busy");
    setError("");

    const result = await postJson("/api/system/shutdown", { confirmation: "shutdown" });

    if (!result.ok) {
      if (result.status === 401) {
        dialogRef.current?.close();
        router.replace("/login");
        router.refresh();
        return;
      }
      setPhase("idle");
      setError(result.message);
      return;
    }

    setPhase("done");
  }

  return (
    <>
      <Button
        variant="ghost"
        onClick={handleOpen}
        aria-label="关闭系统（停止本地服务）"
        title="关闭 Personal OS 服务"
        className="shrink-0"
      >
        关闭
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto w-[min(92vw,32rem)] max-h-[85vh] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            handleClose();
          }
        }}
        onCancel={(event) => {
          if (phase === "busy") {
            event.preventDefault();
          }
        }}
        onClose={handleDialogClose}
      >
        <div className="space-y-4 p-4 md:p-6">
          {phase === "done" ? (
            <>
              <header className="space-y-1">
                <h2 id={titleId} className="text-ink text-base font-semibold">
                  系统正在关闭
                </h2>
                <p role="status" className="text-ink-muted text-sm leading-relaxed">
                  服务已收到关闭请求，稍后本页将无法再打开。数据库已经保存在磁盘上，重启后数据仍在。
                </p>
              </header>
              <div className="border-border bg-surface-muted text-ink space-y-2 rounded-md border p-3 text-sm">
                <p className="font-medium">重新启动</p>
                <p className="text-ink-muted">
                  在项目目录运行：
                  <code className="bg-surface border-border ml-1 rounded border px-1.5 py-0.5 text-xs">
                    pnpm dev:3001
                  </code>
                </p>
                <p className="text-ink-subtle text-xs leading-relaxed">
                  若通过 Docker 部署且使用了自动重启策略，容器可能被重新拉起；请在宿主机执行
                  <code className="bg-surface border-border mx-1 rounded border px-1.5 py-0.5">
                    docker compose stop
                  </code>
                  。
                </p>
              </div>
              <div className="flex justify-end">
                <Button variant="secondary" onClick={handleClose}>
                  关闭提示
                </Button>
              </div>
            </>
          ) : (
            <>
              <header className="space-y-1">
                <h2 id={titleId} className="text-ink text-base font-semibold">
                  关闭 Personal OS？
                </h2>
                <p className="text-ink-muted text-sm leading-relaxed">
                  本地服务会退出，本页及所有已打开标签页将立即无法访问。数据已保存在 SQLite
                  文件中，重启后不会丢失。
                </p>
              </header>

              <ul className="text-ink-muted list-disc space-y-1 pl-5 text-sm leading-relaxed">
                <li>
                  重新启动：在项目目录运行
                  <code className="bg-surface-muted border-border mx-1 rounded border px-1.5 py-0.5 text-xs">
                    pnpm dev:3001
                  </code>
                </li>
                <li>
                  Docker 部署使用自动重启策略时，点击按钮会让容器重启而不是停止；请改用
                  <code className="bg-surface-muted border-border mx-1 rounded border px-1.5 py-0.5">
                    docker compose stop
                  </code>
                  。
                </li>
              </ul>

              {error === "" ? null : (
                <p role="alert" className="text-danger text-sm">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="secondary" onClick={handleClose} disabled={phase === "busy"}>
                  取消
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    void handleConfirm();
                  }}
                  disabled={phase === "busy"}
                  aria-busy={phase === "busy"}
                >
                  {phase === "busy" ? <Spinner label="正在关闭" /> : null}
                  {phase === "busy" ? "关闭中…" : "确认关闭"}
                </Button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
