import type { ReactNode } from "react";
import { MobileTabBar } from "./MobileTabBar";
import { SidebarNav } from "./SidebarNav";
import { TopBar } from "./TopBar";

export type AppShellProps = {
  /** 当前账号邮箱，仅用于顶栏展示。 */
  email: string;
  children: ReactNode;
};

/**
 * 应用壳：桌面「左导航 + 顶栏 + 主内容」，移动端「顶栏 + 主内容 + 底部 Tab」。
 *
 * 断点策略：
 * - `md`（≥768px）以上：左侧固定 240px 导航（`w-60`），主内容用 `md:pl-60` 让位；
 * - `md` 以下：侧边栏 `hidden`，底部 Tab 接管，`<main>` 用
 *   `pb-[calc(5rem+env(safe-area-inset-bottom))]` 精确预留出 Tab 高度 + 安全区。
 *
 * 这里是 Server Component：不含任何状态，`SidebarNav` / `MobileTabBar` / `TopBar`
 * 因为要读 `usePathname()` 才各自是客户端组件。
 */
export function AppShell({ email, children }: AppShellProps) {
  return (
    <div className="bg-canvas min-h-dvh">
      <SidebarNav />

      <div className="flex min-h-dvh flex-col md:pl-60">
        <TopBar email={email} />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:pb-12">
          {children}
        </main>
      </div>

      <MobileTabBar />
    </div>
  );
}
