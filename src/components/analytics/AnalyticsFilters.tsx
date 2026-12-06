import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  ANALYTICS_DOMAINS,
  ANALYTICS_DOMAIN_LABELS,
  ANALYTICS_RANGE_KEYS,
  ANALYTICS_RANGE_LABELS,
  type AnalyticsDomain,
  type AnalyticsRangeKey,
} from "@/modules/analytics/schemas";

const RESET_LINK_CLASS =
  "border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium";

/**
 * 分析页筛选（A04）：原生 `GET` 表单，零客户端状态，筛选全部写进 URL。
 *
 * 预设区间（7/30/90）下日期输入框仍会提交，但 schema 会忽略它们；
 * 只有 `range=custom` 时起止日期才生效。这样"切回近 30 天"不需要清空日期。
 */
export function AnalyticsFilters({
  rangeKey,
  fromLocalDate,
  toLocalDate,
  domain,
}: {
  rangeKey: AnalyticsRangeKey;
  fromLocalDate: string;
  toLocalDate: string;
  domain: AnalyticsDomain;
}) {
  return (
    <form
      method="get"
      action="/analytics"
      className="border-border bg-surface space-y-3 rounded-lg border p-3 md:p-4"
      aria-label="分析筛选"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">日期范围</span>
          <select
            name="range"
            defaultValue={rangeKey}
            className="border-border bg-surface text-ink block min-h-11 w-full rounded-md border px-3 text-base"
          >
            {ANALYTICS_RANGE_KEYS.map((key) => (
              <option key={key} value={key}>
                {ANALYTICS_RANGE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>

        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">开始日期（自定义区间）</span>
          <Input type="date" name="fromLocalDate" defaultValue={fromLocalDate} />
        </label>

        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">结束日期（自定义区间）</span>
          <Input type="date" name="toLocalDate" defaultValue={toLocalDate} />
        </label>

        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">领域</span>
          <select
            name="domain"
            defaultValue={domain}
            className="border-border bg-surface text-ink block min-h-11 w-full rounded-md border px-3 text-base"
          >
            {ANALYTICS_DOMAINS.map((key) => (
              <option key={key} value={key}>
                {ANALYTICS_DOMAIN_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary">
          应用筛选
        </Button>
        <Link href="/analytics" className={RESET_LINK_CLASS}>
          重置筛选
        </Link>
        <p className="text-ink-subtle text-xs">
          自定义区间含首尾，最长 365 天；预设区间以账户时区的今天为终点。
        </p>
      </div>
    </form>
  );
}
