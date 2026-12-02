"use client";

import { useEffect } from "react";

/**
 * 全局错误兜底页。
 *
 * 它替换的是**根布局**，所以必须自带 `<html>` / `<body>`，
 * 也拿不到 `app/layout.tsx` 里 import 的 `globals.css`——因此这里全部用内联样式。
 *
 * 同样不渲染 `error.message` / `error.stack`。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Personal OS] 全局错误", error);
  }, [error]);

  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f7f7f8",
          color: "#1a1c1f",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          padding: "24px",
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <p style={{ fontSize: "0.875rem", color: "#61656d", margin: 0 }}>出错了</p>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600, margin: "8px 0 0" }}>
            应用启动失败
          </h1>
          <p style={{ fontSize: "0.875rem", lineHeight: 1.7, color: "#61656d", marginTop: "12px" }}>
            页面连基础框架都没能渲染出来。请检查服务端日志（通常是数据库或环境变量配置问题），
            修复后重启应用。
          </p>
          {error.digest === undefined ? null : (
            <p
              style={{
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: "0.75rem",
                color: "#8b9098",
                marginTop: "12px",
              }}
            >
              错误编号：{error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "24px",
              minHeight: "48px",
              padding: "0 20px",
              borderRadius: "10px",
              border: "1px solid transparent",
              background: "#2563eb",
              color: "#fff",
              fontSize: "1rem",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            重试
          </button>
        </main>
      </body>
    </html>
  );
}
