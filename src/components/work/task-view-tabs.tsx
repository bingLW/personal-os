import Link from "next/link";
import { cx } from "@/lib/cx";

export const TASK_VIEWS = [
  { key: "today", label: "今天" },
  { key: "week", label: "本周" },
  { key: "all", label: "全部" },
] as const;

export type TaskView = (typeof TASK_VIEWS)[number]["key"];

/**
 * 三视图切换用真实 `<Link>` 写进 URL query，链接可直接分享、刷新后状态不丢。
 * 当前视图之外还保留已有的筛选参数，避免切视图时把筛选清掉。
 */
export function TaskViewTabs({
  active,
  extraParams,
}: {
  active: TaskView;
  extraParams: Readonly<Record<string, string>>;
}) {
  return (
    <nav aria-label="任务视图" className="border-border border-b">
      <ul className="-mb-px flex min-w-max gap-1 overflow-x-auto">
        {TASK_VIEWS.map((view) => {
          const params = new URLSearchParams();
          for (const [key, value] of Object.entries(extraParams)) {
            if (key !== "view" && value !== "") {
              params.set(key, value);
            }
          }
          params.set("view", view.key);
          const selected = view.key === active;
          return (
            <li key={view.key}>
              <Link
                href={`/work/tasks?${params.toString()}`}
                aria-current={selected ? "page" : undefined}
                className={cx(
                  "flex min-h-11 items-center border-b-2 px-4 text-sm transition-colors",
                  selected
                    ? "border-accent text-accent font-medium"
                    : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                {view.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
