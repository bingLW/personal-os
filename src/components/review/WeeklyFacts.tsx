import { EmptyState } from "@/components/ui/EmptyState";
import type { WeeklyFactsDto } from "@/modules/review/dto";
import { formatFactValue, isFactsEmpty, weeklyFactRows } from "./facts";

/**
 * 周复盘「事实统计」表格（T32）。
 *
 * 为什么是一张原生 `<table>` 而不是 `DataTable`：
 * `DataTable` 是"记录列表"的抽象（行来自一个数组、带分页、桌面表格/移动卡片双渲染），
 * 而这里是**固定的 9 行指标**——没有分页、没有行操作，套上去只会多出一份重复 DOM。
 * 两列表格在 360px 下也不会横向溢出（标签最长 5 个字、数值最多 "1 小时 15 分"）。
 * §4.2 第 1 条的例外条款只点名了 `/timeline`，但它的理由（避免双渲染）在这里同样成立，
 * 所以按同一思路处理，并在报告里说明。
 *
 * 视觉上与「我的记录」区分：`bg-surface-muted` + 左侧强调色边 + 明确的说明文案。
 */
export function WeeklyFacts({ facts }: { facts: WeeklyFactsDto }) {
  const rows = weeklyFactRows(facts);
  const empty = isFactsEmpty(rows);

  return (
    <div className="border-border bg-surface-muted overflow-hidden rounded-lg border border-l-4 border-l-accent">
      {empty ? (
        <div className="p-4 pb-0">
          <EmptyState
            className="px-4 py-6"
            title="这一周系统里没有任何记录"
            description="下面 9 个数字都是 0。写「下周重点」之前，先看看右边是不是真的没记东西。"
          />
        </div>
      ) : null}

      <table className="w-full text-sm">
        <caption className="sr-only">
          本周事实统计：{facts.weekStartLocalDate} 至 {facts.weekEndLocalDate}
        </caption>
        <thead>
          <tr className="border-border border-b">
            <th scope="col" className="text-ink-subtle px-4 py-2 text-left text-xs font-medium">
              指标
            </th>
            <th scope="col" className="text-ink-subtle px-4 py-2 text-right text-xs font-medium">
              数值
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-border border-b last:border-b-0">
              <th scope="row" className="text-ink px-4 py-2 text-left font-normal">
                {row.label}
              </th>
              <td className="text-ink px-4 py-2 text-right font-semibold whitespace-nowrap tabular-nums">
                {formatFactValue(row)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="border-border text-ink-subtle border-t px-4 py-2 text-xs leading-relaxed">
        {facts.weekStartLocalDate} 至 {facts.weekEndLocalDate} · 时区 {facts.timeZone} ·
        数字由服务端按数据库重算，不含任何评价或评分。
      </p>
    </div>
  );
}
