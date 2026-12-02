"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

/**
 * 路由级错误兜底页。
 *
 * 原则：**不把内部细节给用户**。
 * - 不渲染 `error.message`（可能是 SQL、文件路径、堆栈片段）
 * - 不渲染 `error.stack`
 * - 只把错误打到浏览器控制台，服务端日志由 `logger` 负责
 *
 * `reset()` 是 Next 提供的重试入口：重新渲染该路由段而不刷新整页。
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 只留在浏览器控制台，方便用户反馈时截图；不会出现在页面上
    console.error("[Personal OS] 页面渲染失败", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <p className="text-ink-subtle text-sm font-medium">出错了</p>
      <h1 className="text-ink mt-2 text-2xl font-semibold">页面没能正常显示</h1>
      <p className="text-ink-muted mt-3 text-sm leading-relaxed">
        可以重试一次。如果反复出现，请查看服务端日志，或重启应用后再试。
      </p>

      {error.digest === undefined ? null : (
        <p className="text-ink-subtle mt-3 font-mono text-xs">错误编号：{error.digest}</p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={reset} size="lg">
          重试
        </Button>
        <Link
          href="/dashboard"
          className="border-border bg-surface text-ink inline-flex min-h-12 items-center rounded-md border px-5 text-base font-medium"
        >
          回到今日总览
        </Link>
      </div>
    </main>
  );
}
