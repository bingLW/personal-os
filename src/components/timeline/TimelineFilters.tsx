import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  TIMELINE_DEFAULT_PAGE_SIZE,
  TIMELINE_TYPE_LABELS,
  TIMELINE_TYPES,
  type TimelineType,
} from "@/modules/timeline/schemas";
import { TIMELINE_PAGE_PATH } from "./rules";

export type TimelineFiltersProps = {
  /** 当前生效的类型（`?types` 被省略时是全六类）。 */
  selectedTypes: readonly TimelineType[];
  /** 当前生效的区间（不是"用户填的"——没填时就是默认最近 N 天）。 */
  fromLocalDate: string;
  toLocalDate: string;
  pageSize: number;
};

const RESET_LINK_CLASS =
  "border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium";

/**
 * 时间线筛选（T30）：**原生 `GET` 表单**，零客户端状态。
 *
 * 为什么不用 `FilterBar`：那是个客户端组件，只支持 text / select 两种控件，塞不下
 * 6 个复选框 + 2 个 `type="date"`。原生 GET 表单提交后由服务端直接从 URL 读筛选，
 * 不需要 `useState`，也不会出现"表单值和列表不同步"这种经典 bug。
 *
 * 两个细节：
 * - 复选框的 `name` 全是 `types`，浏览器会提交成 `?types=A&types=B`；
 * - 一个都不勾 = 不提交任何 `types` 参数 = 六类全看（与 API「不传 `types` 即全查」一致）。
 */
export function TimelineFilters({
  selectedTypes,
  fromLocalDate,
  toLocalDate,
  pageSize,
}: TimelineFiltersProps) {
  const selected = new Set<TimelineType>(selectedTypes);

  return (
    <form
      method="get"
      action={TIMELINE_PAGE_PATH}
      className="border-border bg-surface space-y-4 rounded-lg border p-3 md:p-4"
    >
      {/*
        原生 GET 表单会整串替换查询串。非默认的 pageSize 用 hidden 带过去，
        否则用户只是换了个类型，分页大小就被静默改回 14 天。
      */}
      {pageSize === TIMELINE_DEFAULT_PAGE_SIZE ? null : (
        <input type="hidden" name="pageSize" value={pageSize} />
      )}

      <fieldset className="min-w-0">
        <legend className="text-ink-subtle text-xs font-medium">类型</legend>
        <div className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          {TIMELINE_TYPES.map((type) => (
            <label key={type} className="text-ink flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="types"
                value={type}
                defaultChecked={selected.has(type)}
                className="accent-accent size-5 shrink-0"
              />
              <span className="min-w-0 break-words">{TIMELINE_TYPE_LABELS[type]}</span>
            </label>
          ))}
        </div>
        <p className="text-ink-subtle mt-1 text-xs">都不勾选 = 六类全部显示</p>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">开始日期</span>
          <Input type="date" name="fromLocalDate" defaultValue={fromLocalDate} />
        </label>

        <label className="block min-w-0 space-y-1">
          <span className="text-ink-subtle text-xs font-medium">结束日期</span>
          <Input type="date" name="toLocalDate" defaultValue={toLocalDate} />
        </label>

        <div className="flex items-end gap-2 sm:col-span-2 lg:justify-end">
          <Button type="submit" className="min-w-24">
            筛选
          </Button>
          <Link href={TIMELINE_PAGE_PATH} className={RESET_LINK_CLASS}>
            重置
          </Link>
        </div>
      </div>
    </form>
  );
}
