import Link from "next/link";
import {
  shiftWeekStart,
  weekEndLocalDate,
  WEEKDAY_LABELS,
  type WeekStartsOn,
} from "@/modules/review/rules/week";

/**
 * 周复盘的周切换（T32，服务端组件）。
 *
 * 周键一律由 `shiftWeekStart()` / `weekEndLocalDate()` 算（T31 已导出的纯函数），
 * 页面里**不写**任何日期加减——周界错一天，两周的数据就会记到同一行或同一周被拆成两行，
 * 而且不会报错。
 *
 * 三个入口：上一周 / 下一周 / 本周。当前就在本周时「本周」渲染成不可点的文本
 * （`aria-current="date"`），而不是一个指向自己的链接。
 */
const NAV_LINK_CLASS =
  "border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3 text-sm";
const NAV_CURRENT_CLASS = "text-ink-muted inline-flex min-h-11 items-center px-1 text-sm";

export function WeeklyReviewWeekNav({
  weekStart,
  currentWeekStart,
  weekStartsOn,
}: {
  weekStart: string;
  currentWeekStart: string;
  weekStartsOn: WeekStartsOn;
}) {
  const previous = shiftWeekStart(weekStart, -1);
  const next = shiftWeekStart(weekStart, 1);
  const weekEnd = weekEndLocalDate(weekStart);
  const isCurrent = weekStart === currentWeekStart;

  return (
    <nav
      aria-label="切换复盘周"
      className="border-border bg-surface flex flex-wrap items-center gap-3 rounded-lg border p-3"
    >
      <Link
        href={`/review/weekly?weekStartLocalDate=${previous}`}
        rel="prev"
        className={NAV_LINK_CLASS}
      >
        上一周
      </Link>

      <p className="text-ink min-w-0 text-sm font-medium break-words">
        {weekStart} 至 {weekEnd}
        <span className="text-ink-subtle ml-2 text-xs font-normal">
          （每周从{WEEKDAY_LABELS[weekStartsOn]}开始）
        </span>
      </p>

      <Link href={`/review/weekly?weekStartLocalDate=${next}`} rel="next" className={NAV_LINK_CLASS}>
        下一周
      </Link>

      {isCurrent ? (
        <span aria-current="date" className={NAV_CURRENT_CLASS}>
          本周
        </span>
      ) : (
        <Link href="/review/weekly" className={NAV_LINK_CLASS}>
          回到本周
        </Link>
      )}
    </nav>
  );
}
