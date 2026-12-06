"use client";

import { useEffect } from "react";

/**
 * 只在生产构建注册 Service Worker。
 *
 * dev / E2E 不注册：避免静态缓存把热更新后的 chunk 变成旧版本，
 * 也避免测试进程里留下跨用例的缓存状态。离线队列本身不依赖 SW。
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      return;
    }
    if (!("serviceWorker" in navigator)) {
      return;
    }

    const register = async (): Promise<void> => {
      try {
        await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      } catch {
        // 注册失败不影响应用；离线队列不依赖 Service Worker。
      }
    };

    void register();
  }, []);

  return null;
}
