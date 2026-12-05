import { EmptyState } from "@/components/ui/EmptyState";
import type { DailyFactsDto } from "@/modules/review/dto";
import { dailyFactRows, formatFactValue, isFactsEmpty } from "./facts";

/**
 * 日复盘「事实统计」面板（T32）。
 *
 * 两条刻意为之的设计：
 * 1. **数字永远显示，哪怕是 0**。0 是真数据（"系统里这一天确实没有记录"），
 *    把 8 个 0 藏进空态会让用户以为统计没跑。
 * 2. 全部为 0 时**额外**给一个 `EmptyState` 提示（§4.2 第 3 条要求空态用
 *    `EmptyState`），但不替换数字——两者说的是不同的事：一个是"发生了什么"，
 *    一个是"什么都没发生"。
 *
 * 视觉上与「我的记录」区分：这块用 `bg-surface-muted` + 左侧强调色边，
 * 并且明确写出"系统数出来的，不是你写的"（§4.2 第 5 条）。
 */
export function DailyFacts({ facts }: { facts: DailyFactsDto }) {
  const rows = dailyFactRows(facts);
  const empty = isFactsEmpty(rows);

  return (
    <div className="border-border bg-surface-muted rounded-lg border border-l-4 border-l-accent p-4">
      {empty ? (
        <EmptyState
          className="mb-4 px-4 py-6"
          title="这一天系统里没有任何记录"
          description="下面 8 个数字都是 0。去「我的记录」写两句，或者明天再来。"
        />
      ) : null}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {rows.map((row) => (
          <div key={row.key} className="min-w-0">
            <dt className="text-ink-subtle text-xs">{row.label}</dt>
            <dd className="text-ink text-base font-semibold break-words tabular-nums">
              {formatFactValue(row)}
            </dd>
          </div>
        ))}
      </dl>

      <p className="border-border text-ink-subtle mt-4 border-t pt-3 text-xs leading-relaxed">
        {facts.localDate} · 时区 {facts.timeZone} · 数字来自任务、日志、训练、学习与快速记录，
        不含任何评价或评分。
      </p>
    </div>
  );
}
