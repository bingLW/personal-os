import type { DistributionItemDto } from "@/modules/analytics/dto";
import { EmptyState } from "@/components/ui/EmptyState";

export type DistributionBarsProps = {
  title: string;
  /** 统计口径说明，同时进入无障碍名称。 */
  description: string;
  unit: string;
  items: readonly DistributionItemDto[];
  emptyTitle?: string;
  emptyDescription?: string;
};

/**
 * 横向分布条（A03）。
 *
 * 适合"固定枚举 + 少量类目"的分布（项目/任务/RAID 状态、训练类型等）：
 * 每一行都是 文字 + 数值 + 比例条，天生不会横向溢出，也不靠颜色区分含义。
 * 计数为 0 的类目照样列出来，让人看到"这一类确实是 0"。
 */
export function DistributionBars({
  title,
  description,
  unit,
  items,
  emptyTitle = "暂无数据",
  emptyDescription = "该区间还没有真实记录。",
}: DistributionBarsProps) {
  const total = items.reduce((sum, item) => sum + item.count, 0);

  if (items.length === 0 || total === 0) {
    return (
      <div className="min-w-0">
        <h3 className="text-ink text-sm font-medium">{title}</h3>
        <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>
        <EmptyState className="mt-3" title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  const max = Math.max(...items.map((item) => item.count), 1);

  return (
    <div className="min-w-0">
      <h3 className="text-ink text-sm font-medium">{title}</h3>
      <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>

      <ul className="mt-3 space-y-2" aria-label={`${title}，单位${unit}，共 ${total}${unit}`}>
        {items.map((item) => (
          <li key={item.key} className="grid grid-cols-[minmax(4.5rem,auto)_1fr_auto] items-center gap-2 text-sm">
            <span className="text-ink-muted min-w-0 truncate">{item.label}</span>
            <span
              className="bg-surface-muted h-2.5 overflow-hidden rounded-full"
              role="img"
              aria-label={`${item.label} ${item.count}${unit}`}
            >
              <span
                className="bg-accent block h-full rounded-full"
                style={{ width: `${(item.count / max) * 100}%` }}
              />
            </span>
            <span className="text-ink tabular-nums">
              {item.count}
              {unit}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-ink-subtle mt-2 text-xs">
        合计 {total}
        {unit}
      </p>
    </div>
  );
}
