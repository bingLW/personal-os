"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { postJson } from "@/lib/api/client";
import { NAV_ITEMS } from "./nav-items";
import { ShutdownButton } from "./ShutdownButton";

/** 从当前路径推断页面标题；推断不出就回落到产品名。 */
function resolveTitle(pathname: string): string {
  const hit = NAV_ITEMS.find(
    (item) => item.href !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`)),
  );
  return hit?.label ?? "Personal OS";
}

export type TopBarProps = {
  email: string;
};

/**
 * 顶栏：页面标题 + 当前账号 + 关闭系统 + 退出登录。
 *
 * 「关闭系统」会停止本地服务进程（见 ShutdownButton），与退出登录不同：
 * 后者只清会话，服务继续运行。
 *
 * 退出走 `POST /api/auth/logout`（服务端撤销会话并清 Cookie），
 * 成功后 `replace("/login")` 再 `refresh()`，确保 RSC 缓存不残留已登录内容。
 */
export function TopBar({ email }: TopBarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogout(): Promise<void> {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);

    const result = await postJson("/api/auth/logout", {});
    if (!result.ok) {
      setPending(false);
      setError(result.message);
      return;
    }

    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="border-border bg-surface/90 sticky top-0 z-20 border-b backdrop-blur">
      <div className="flex min-h-14 items-center gap-3 px-4 md:px-6">
        <h1 className="text-ink truncate text-base font-semibold">{resolveTitle(pathname)}</h1>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-ink-muted hidden max-w-48 truncate text-sm sm:inline" title={email}>
            {email}
          </span>
          <ShutdownButton />
          <Button
            variant="secondary"
            onClick={handleLogout}
            disabled={pending}
            aria-busy={pending}
            className="shrink-0"
          >
            {pending ? <Spinner label="正在退出" /> : null}
            {pending ? "退出中…" : "退出登录"}
          </Button>
        </div>
      </div>

      {error === null ? null : (
        <p role="alert" className="bg-danger-soft text-danger px-4 py-2 text-xs md:px-6">
          {error}
        </p>
      )}
    </header>
  );
}
