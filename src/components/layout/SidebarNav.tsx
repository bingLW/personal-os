"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";
import {
  NAV_ITEMS,
  NavIcon,
  UNIMPLEMENTED_HINT,
  UPCOMING_PHASE_LABEL,
  isImplementedNavItem,
} from "./nav-items";

/** 判断当前路径是否命中某个导航项（子路由也算命中）。 */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 桌面左侧导航。
 *
 * `md` 以下整块隐藏，改由 `MobileTabBar` 承担导航（同一个 `NAV_ITEMS` 数据源，
 * 只是移动端只取 5 项）。
 */
export function SidebarNav() {
  const pathname = usePathname();

  return (
    <aside className="border-border bg-surface hidden border-r md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:flex-col">
      <div className="border-border flex min-h-14 items-center border-b px-4">
        <span className="text-ink text-sm font-semibold tracking-tight">Personal OS</span>
      </div>

      <nav aria-label="主导航" className="flex-1 overflow-y-auto p-2">
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            if (!isImplementedNavItem(item)) {
              // 未实现：`<span aria-disabled>`，不是链接 —— 导航诚实性
              return (
                <li key={item.key}>
                  <span
                    aria-disabled="true"
                    title={UNIMPLEMENTED_HINT}
                    className="text-ink-subtle flex min-h-11 cursor-not-allowed items-center gap-3 rounded-md px-3 text-sm select-none"
                  >
                    <NavIcon name={item.icon} className="size-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                    <span className="bg-surface-muted text-ink-subtle ml-auto rounded-full px-1.5 py-0.5 text-[10px] leading-4">
                      {UPCOMING_PHASE_LABEL}
                    </span>
                  </span>
                </li>
              );
            }

            const active = isActive(pathname, item.href);
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm transition-colors",
                    active
                      ? "bg-accent-soft text-accent font-medium"
                      : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                  )}
                >
                  <NavIcon name={item.icon} className="size-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <p className="border-border text-ink-subtle border-t px-4 py-3 text-xs leading-relaxed">
        标注「{UPCOMING_PHASE_LABEL}」的模块尚未实现，当前阶段不提供入口。
      </p>
    </aside>
  );
}
