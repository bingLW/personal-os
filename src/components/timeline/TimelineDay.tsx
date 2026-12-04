import { formatLocalDateHuman, formatLocalDateWeekday } from "@/lib/dates";
import type { TimelineDayDto } from "@/modules/timeline/dto";
import { TimelineItem } from "./TimelineItem";

export type TimelineDayProps = {
  day: TimelineDayDto;
  timeZone: string;
};

/**
 * 时间线上的一天（T30）：`<section>` + 日期标题 + `<ol>`。
 *
 * 三处刻意的选择：
 * - 正文用 **`<ol>`** 而不是 `<ul>`：组内是"按时间倒序"的有序序列，序号由 CSS 隐掉，
 *   语义仍然是"这一天的第 1/2/3 条"；
 * - 日期标题用 `formatLocalDateHuman` + `formatLocalDateWeekday`（都按 UTC 格式化
 *   "零点的 Date"），所以无论服务器时区是什么，标题永远等于 `localDate` 那一天；
 * - **不显示"这一天几条"**：某类被截断时（单类最多 200 条）这里会少报，
 *   而一条"看起来精确其实偏小"的计数比没有计数更糟。真总数在截断提示里给。
 */
export function TimelineDay({ day, timeZone }: TimelineDayProps) {
  const headingId = `timeline-day-${day.localDate}`;

  return (
    <section
      aria-labelledby={headingId}
      className="border-border bg-surface rounded-lg border p-4 md:p-5"
    >
      <header className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 id={headingId} className="text-ink text-base font-semibold">
          {formatLocalDateHuman(day.localDate)}
        </h2>
        <span className="text-ink-muted text-sm">{formatLocalDateWeekday(day.localDate)}</span>
      </header>

      <ol className="m-0 list-none p-0">
        {day.items.map((item) => (
          <TimelineItem key={item.id} item={item} timeZone={timeZone} />
        ))}
      </ol>
    </section>
  );
}
