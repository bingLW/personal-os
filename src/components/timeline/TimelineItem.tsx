import { formatInTimeZone } from "@/lib/dates";
import type { TimelineItemDto } from "@/modules/timeline/dto";
import { TimelineTypeBadge } from "./TimelineTypeBadge";

export type TimelineItemProps = {
  item: TimelineItemDto;
  /** owner 时区：时间必须按它显示，不能读进程时区，也不能用 UTC。 */
  timeZone: string;
};

/**
 * 时间线上的一条记录（T30）。
 *
 * - 时间用 `formatInTimeZone(occurredAt, timeZone)`：DTO 里给的是 UTC ISO 串，
 *   直接切片会显示成 UTC 时刻，和"当天"的分组键对不上；
 * - `<time dateTime={ISO}>` 让机器可读值保持 UTC 原文，人读的是本地时刻；
 * - 顺序完全由服务端给（生效时间倒序），这里**不排序**——重排会让"页内顺序"
 *   与"跨页顺序"依赖两套规则。
 */
export function TimelineItem({ item, timeZone }: TimelineItemProps) {
  const time = formatInTimeZone(new Date(item.occurredAt), timeZone, {
    hour: "2-digit",
    minute: "2-digit",
    // 用 `hourCycle: "h23"` 而不是 `hour12: false`：后者在部分 locale/ICU 下会退化成 h24，
    // 把午夜显示成「24:00」，让同一天里出现一个不存在的钟点。
    hourCycle: "h23",
  });

  return (
    <li className="border-border flex items-start gap-3 border-t py-3 first:border-t-0 first:pt-0 last:pb-0">
      <time
        dateTime={item.occurredAt}
        className="text-ink-muted w-12 shrink-0 pt-0.5 text-sm tabular-nums"
      >
        {time}
      </time>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <TimelineTypeBadge type={item.type} />
          <p className="text-ink min-w-0 text-sm break-words">{item.title}</p>
        </div>
        {item.subtitle === null ? null : (
          <p className="text-ink-subtle text-xs break-words">{item.subtitle}</p>
        )}
      </div>
    </li>
  );
}
