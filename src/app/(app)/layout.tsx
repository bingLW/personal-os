import { AppShell } from "@/components/layout/AppShell";
import { requireOwner } from "@/server/auth/current-owner";

/**
 * 受保护路由组布局。
 *
 * 鉴权只有一处：`requireOwner()`（RSC 侧唯一入口，§11.3）。
 * `proxy.ts` 只做乐观重定向，不作为安全边界。
 */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const owner = await requireOwner();

  return <AppShell email={owner.email}>{children}</AppShell>;
}
