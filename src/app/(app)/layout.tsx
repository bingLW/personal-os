import { requireOwner } from "@/server/auth/current-owner";

/**
 * 应用壳（受保护路由组）—— Phase 0 最小版本。
 *
 * 真正的桌面左导航 + 移动底部导航（AppShell / SidebarNav / MobileTabBar / TopBar）
 * 由 T07 实现；本轮只保证「未登录不能进、已登录能渲染」。
 */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const owner = await requireOwner();

  return (
    <div className="min-h-dvh">
      <header className="border-border bg-surface border-b">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <span className="text-ink text-sm font-semibold">Personal OS</span>
          <span className="text-ink-muted truncate text-sm">{owner.email}</span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
