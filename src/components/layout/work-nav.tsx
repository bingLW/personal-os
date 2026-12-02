"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";
import { UNIMPLEMENTED_HINT } from "./nav-items";

/**
 * 工作模块二级导航（phase1-design.md §6.4）。
 *
 * 放在主 `NAV_ITEMS` 之外，避免移动端底部 Tab 溢出。
 * 与一级导航同样遵守诚实性：只给已经落地的页面真实 href。
 * T19 起项目 / 任务 / 里程碑 / RAID / 工作日志五个入口全部可用。
 */
export type WorkNavItem = {
  key: string;
  label: string;
  href: string | null;
};

export const WORK_NAV_ITEMS: readonly WorkNavItem[] = [
  { key: "projects", label: "项目", href: "/work/projects" },
  { key: "tasks", label: "任务", href: "/work/tasks" },
  { key: "milestones", label: "里程碑", href: "/work/milestones" },
  { key: "raid", label: "RAID", href: "/work/raid" },
  { key: "work-logs", label: "工作日志", href: "/work/work-logs" },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function WorkNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="工作模块导航" className="border-border border-b">
      {/* 窄屏内部横向滚动，不撑破页面宽度 */}
      <ul className="-mb-px flex min-w-max gap-1 overflow-x-auto">
        {WORK_NAV_ITEMS.map((item) => {
          if (item.href === null) {
            return (
              <li key={item.key}>
                <span
                  aria-disabled="true"
                  title={UNIMPLEMENTED_HINT}
                  className="text-ink-subtle flex min-h-11 cursor-not-allowed items-center px-3 text-sm select-none"
                >
                  {item.label}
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
                  "flex min-h-11 items-center border-b-2 px-3 text-sm transition-colors",
                  active
                    ? "border-accent text-accent font-medium"
                    : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
