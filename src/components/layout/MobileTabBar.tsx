"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";
import {
  MOBILE_TAB_ITEMS,
  NavIcon,
  UNIMPLEMENTED_HINT,
  isImplementedNavItem,
} from "./nav-items";

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 移动端底部导航（`md` 以上隐藏）。
 *
 * 三点约束：
 * 1. `fixed bottom-0` 脱离文档流，因此 `AppShell` 的 `<main>` 必须留出等高内边距，
 *    否则最后一段内容会被永久遮住——这是移动端最常见的低级错误。
 * 2. 每项 `min-h-14`（56px）> 44px，满足触控目标要求。
 * 3. `pb-[env(safe-area-inset-bottom)]` 兜住 iPhone 底部横条。
 */
export function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="底部导航"
      className="border-border bg-surface fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex items-stretch">
        {MOBILE_TAB_ITEMS.map((item) => {
          if (!isImplementedNavItem(item)) {
            return (
              <li key={item.key} className="flex-1">
                <span
                  aria-disabled="true"
                  title={UNIMPLEMENTED_HINT}
                  className="text-ink-subtle flex min-h-14 cursor-not-allowed flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] leading-none select-none"
                >
                  <NavIcon name={item.icon} className="size-5" />
                  <span className="truncate">{item.label}</span>
                </span>
              </li>
            );
          }

          const active = isActive(pathname, item.href);
          return (
            <li key={item.key} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] leading-none transition-colors",
                  active ? "text-accent font-medium" : "text-ink-muted hover:text-ink",
                )}
              >
                <NavIcon name={item.icon} className="size-5" />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
