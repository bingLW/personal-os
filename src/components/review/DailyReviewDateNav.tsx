import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { addLocalDays } from "@/lib/dates";

/**
 * 日复盘的日期切换（T32，服务端组件）。
 *
 * 日期放在 URL（`?localDate=`）而不是组件状态里：
 * "刷新不丢""能贴链接给未来的自己""上一天/下一天是普通链接"三件事同时成立，
 * 与任务页三视图、时间线筛选是同一套做法。
 *
 * 前后一天用 `addLocalDays()` 算（UTC 零点算术），不碰 `getDate()` 这类本机时区 API。
 */
const NAV_LINK_CLASS =
  "border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3 text-sm";
const NAV_CURRENT_CLASS = "text-ink-muted inline-flex min-h-11 items-center px-1 text-sm";

export function DailyReviewDateNav({
  localDate,
  todayLocalDate,
}: {
  localDate: string;
  todayLocalDate: string;
}) {
  const previous = addLocalDays(localDate, -1);
  const next = addLocalDays(localDate, 1);
  const isToday = localDate === todayLocalDate;

  return (
    <nav
      aria-label="切换复盘日期"
      className="border-border bg-surface flex flex-wrap items-end gap-3 rounded-lg border p-3"
    >
      <Link href={`/review/daily?localDate=${previous}`} rel="prev" className={NAV_LINK_CLASS}>
        上一天
      </Link>

      <form
        method="get"
        action="/review/daily"
        className="flex min-w-0 flex-wrap items-end gap-2"
      >
        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">日期</span>
          <Input type="date" name="localDate" defaultValue={localDate} className="min-w-0" />
        </label>
        <Button type="submit" variant="secondary">
          查看
        </Button>
      </form>

      <Link href={`/review/daily?localDate=${next}`} rel="next" className={NAV_LINK_CLASS}>
        下一天
      </Link>

      {isToday ? (
        <span aria-current="date" className={NAV_CURRENT_CLASS}>
          今天
        </span>
      ) : (
        <Link href="/review/daily" className={NAV_LINK_CLASS}>
          回到今天
        </Link>
      )}
    </nav>
  );
}
