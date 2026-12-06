import { EmptyState } from "@/components/ui/EmptyState";
import { ChartTable } from "./ChartTable";

export type CategorySeries = {
  key: string;
  label: string;
  values: readonly number[];
};

export type CategoryBarChartProps = {
  title: string;
  /** 统计口径 / 区间说明，同时进入无障碍名称。 */
  description: string;
  /** 纵轴单位；计数类写"条""次"。 */
  unit: string;
  /** 横轴类目（如周首日 MM-DD）。 */
  categories: readonly string[];
  series: readonly CategorySeries[];
  emptyTitle?: string;
  emptyDescription?: string;
};

/** 系列配色 + 图例文字：颜色只做辅助，图例永远带文字。 */
const SERIES_CLASSES = ["text-accent", "text-info", "text-success"] as const;

/**
 * 按周/按类的分组柱图（A03，原生 SVG）。
 *
 * - 纵轴从 0 起，不截断，避免小样本被放大成"大幅增长"；
 * - 全部为 0 时不画一排 0 高柱子，直接给空态；
 * - 类目多时横轴只标首尾与少量刻度，完整数值在数据表里。
 */
export function CategoryBarChart({
  title,
  description,
  unit,
  categories,
  series,
  emptyTitle = "暂无数据",
  emptyDescription = "该区间还没有真实记录，录入后会按周汇总显示。",
}: CategoryBarChartProps) {
  const totals = series.flatMap((item) => item.values);
  const hasData = categories.length > 0 && totals.some((value) => value > 0);

  if (!hasData) {
    return (
      <div className="min-w-0">
        <h3 className="text-ink text-sm font-medium">{title}</h3>
        <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>
        <EmptyState className="mt-3" title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  const width = 640;
  const height = 200;
  const padding = { top: 16, right: 12, bottom: 28, left: 36 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const max = Math.max(...totals, 1);

  const groupWidth = innerWidth / categories.length;
  const barWidth = Math.min(18, (groupWidth * 0.7) / series.length);
  const groupPadding = (groupWidth - barWidth * series.length) / 2;

  const yAt = (value: number): number => padding.top + innerHeight - (value / max) * innerHeight;

  return (
    <div className="min-w-0">
      <h3 className="text-ink text-sm font-medium">{title}</h3>
      <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>

      {series.length > 1 ? (
        <ul className="text-ink-muted mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {series.map((item, index) => (
            <li key={item.key} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`size-2.5 shrink-0 rounded-sm bg-current ${SERIES_CLASSES[index % SERIES_CLASSES.length]}`}
              />
              {item.label}
            </li>
          ))}
        </ul>
      ) : null}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="text-ink-subtle mt-2 h-auto w-full"
        role="img"
        aria-label={`${title}，单位${unit}，共 ${categories.length} 个类目。${description}`}
      >
        <line
          x1={padding.left}
          y1={padding.top + innerHeight}
          x2={padding.left + innerWidth}
          y2={padding.top + innerHeight}
          stroke="currentColor"
          strokeOpacity={0.3}
        />
        <text x={padding.left - 6} y={yAt(max) + 3} textAnchor="end" fontSize="10" fill="currentColor">
          {max}
        </text>
        <text x={padding.left - 6} y={padding.top + innerHeight + 3} textAnchor="end" fontSize="10" fill="currentColor">
          0
        </text>

        {categories.map((category, categoryIndex) => {
          const groupX = padding.left + categoryIndex * groupWidth;
          return (
            <g key={`${category}-${categoryIndex}`}>
              {series.map((item, seriesIndex) => {
                const value = item.values[categoryIndex] ?? 0;
                const barHeight = (value / max) * innerHeight;
                return (
                  <rect
                    key={item.key}
                    x={groupX + groupPadding + seriesIndex * barWidth}
                    y={padding.top + innerHeight - barHeight}
                    width={Math.max(barWidth - 1, 1)}
                    height={barHeight}
                    fill="currentColor"
                    className={SERIES_CLASSES[seriesIndex % SERIES_CLASSES.length]}
                  />
                );
              })}
              {categoryIndex === 0 ||
              categoryIndex === categories.length - 1 ||
              categories.length <= 6 ||
              categoryIndex % Math.ceil(categories.length / 6) === 0 ? (
                <text
                  x={groupX + groupWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                >
                  {category}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      <ChartTable
        caption={`${title}数据表`}
        headers={["周期", ...series.map((item) => `${item.label}（${unit}）`)]}
        rows={categories.map((category, categoryIndex) => [
          category,
          ...series.map((item) => item.values[categoryIndex] ?? 0),
        ])}
      />
    </div>
  );
}
