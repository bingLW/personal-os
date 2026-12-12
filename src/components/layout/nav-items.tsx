import type { ReactNode } from "react";

/**
 * 导航项的唯一定义处。
 *
 * **导航诚实性**（phase0-design.md §T07 硬要求）：
 * 只给已落地的页面 `href`；未实现的模块 `href` 必须是 `null` —— 渲染成
 * `<span aria-disabled>`，**绝不能**是 `<a>` / `<Link>`。一个点了 404 的链接
 * 比一个明确标注"未实现"的占位更糟：前者让人以为功能存在，只是坏了。
 *
 * Phase 1 T13 起「工作」指向 `/work/projects`，T21 起「快速记录」指向 `/capture`；
 * Phase 2 T33 起健身 / 学习 / 复盘 / 时间线全部落地，不再有占位项。
 */

export type NavIconName =
  | "today"
  | "capture"
  | "work"
  | "fitness"
  | "learning"
  | "analytics"
  | "diary"
  | "review"
  | "timeline"
  | "settings";

export type NavItem = {
  /** 稳定标识，用于移动端 Tab 挑选与 React key。 */
  key: string;
  label: string;
  /** 已实现的路由；`null` 表示当前阶段尚未实现（不是链接）。 */
  href: string | null;
  icon: NavIconName;
};

/** 已实现的导航项（`href` 收窄为 `string`，可直接交给 `Link`）。 */
export type ImplementedNavItem = NavItem & { href: string };

/** 类型守卫：把 `NavItem` 收窄为 `ImplementedNavItem`。 */
export function isImplementedNavItem(item: NavItem): item is ImplementedNavItem {
  return item.href !== null;
}

/** 未实现项的提示文案（同时用作 `title` 与视觉标注）。 */
export const UNIMPLEMENTED_HINT = "Phase 2 提供";

/** 侧栏徽章里的短标签（与提示文案同源，避免两处各写一份）。 */
export const UPCOMING_PHASE_LABEL = UNIMPLEMENTED_HINT.replace(" 提供", "");

/** 桌面侧边栏的完整导航（顺序即展示顺序）。 */
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "dashboard", label: "今日", href: "/dashboard", icon: "today" },
  { key: "capture", label: "快速记录", href: "/capture", icon: "capture" },
  { key: "work", label: "工作", href: "/work/projects", icon: "work" },
  { key: "fitness", label: "健身", href: "/fitness", icon: "fitness" },
  { key: "learning", label: "学习", href: "/learning", icon: "learning" },
  { key: "analytics", label: "数据分析", href: "/analytics", icon: "analytics" },
  { key: "diary", label: "日记洞察", href: "/diary", icon: "diary" },
  { key: "review", label: "复盘", href: "/review", icon: "review" },
  { key: "timeline", label: "时间线", href: "/timeline", icon: "timeline" },
  { key: "settings", label: "设置", href: "/settings", icon: "settings" },
];

/** 移动端底部 Tab 的 5 个位置（宽度紧张，只放最常用 + 设置）。 */
const MOBILE_TAB_KEYS = ["dashboard", "capture", "work", "fitness", "settings"] as const;

function pickNavItem(key: string): NavItem {
  const found = NAV_ITEMS.find((item) => item.key === key);
  if (found === undefined) {
    // 键名与 NAV_ITEMS 同文件定义，属于编译期可知的错误，直接炸掉比静默丢项好
    throw new Error(`导航项 "${key}" 未在 NAV_ITEMS 中定义`);
  }
  return found;
}

export const MOBILE_TAB_ITEMS: readonly NavItem[] = MOBILE_TAB_KEYS.map(pickNavItem);

/** 图标路径。统一 24×24 视框、描边风格，尺寸由调用方给。 */
const ICON_CONTENT: Record<NavIconName, ReactNode> = {
  today: (
    <>
      <path d="M8 3v4M16 3v4M4 10h16" strokeLinecap="round" />
      <path d="M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z" />
    </>
  ),
  capture: <path d="M12 6v12M6 12h12" strokeLinecap="round" />,
  work: (
    <>
      <path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9z" />
      <path d="M9 9V7a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 14h16" strokeLinecap="round" />
    </>
  ),
  fitness: <path d="M7 9v6M4 10v4M17 9v6M20 10v4M7 12h10" strokeLinecap="round" />,
  learning: (
    <path d="M5 5h5a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H5V5zM19 5h-5a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h5V5z" />
  ),
  analytics: (
    <>
      <path d="M4 20h16" strokeLinecap="round" />
      <path d="M7 17v-5M12 17V7M17 17v-8" strokeLinecap="round" />
    </>
  ),
  diary: (
    <>
      <path d="M6 4h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      <path d="M8 8h6M8 12h6M8 16h4" strokeLinecap="round" />
    </>
  ),
  review: (
    <>
      <path d="M8 6H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2" />
      <path d="M9 4h6v4H9zM9 13l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  timeline: (
    <>
      <path d="M4 12h16" strokeLinecap="round" />
      <circle cx="7" cy="12" r="2" />
      <circle cx="13" cy="12" r="2" />
      <circle cx="18" cy="12" r="2" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
};

export type NavIconProps = {
  name: NavIconName;
  className?: string;
};

/** 装饰性图标：一律 `aria-hidden`，语义由相邻文字承担。 */
export function NavIcon({ name, className }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_CONTENT[name]}
    </svg>
  );
}
