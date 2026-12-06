import { EmptyState } from "@/components/ui/EmptyState";
import { ChartTable } from "./ChartTable";

export type LinePoint = {
  label: string;
  value: number;
};

export type LineChartProps = {
  title: string;
  /** 统计口径 / 区间说明，同时进入无障碍名称。 */
  description: string;
  unit: string;
  points: readonly LinePoint[];
  emptyTitle?: string;
  emptyDescription?: string;
};

/**
 * 单指标折线（A03，原生 SVG，不引图表库）。
 *
 * - 每个图表只画一个指标 + 一个单位：kg / % / cm 永不共用纵轴；
 * - 只连真实数据点，**不补点、不插值**；单点时居中显示；
 * - 空数组显示空态，不画一条"0"的假线；
 * - 图下方始终附数据表，Tooltip 不是读数的唯一途径。
 */
export function LineChart({
  title,
  description,
  unit,
  points,
  emptyTitle = "暂无数据",
  emptyDescription = "录入记录后，这里会显示按发生日期统计的趋势。",
}: LineChartProps) {
  if (points.length === 0) {
    return (
      <div className="min-w-0">
        <h3 className="text-ink text-sm font-medium">{title}</h3>
        <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>
        <EmptyState className="mt-3" title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  const width = 360;
  const height = 180;
  const padding = { top: 16, right: 16, bottom: 28, left: 52 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const flat = max === min;
  const span = max - min || 1;

  const xAt = (index: number): number =>
    points.length === 1
      ? padding.left + innerWidth / 2
      : padding.left + (index / (points.length - 1)) * innerWidth;
  const yAt = (value: number): number =>
    flat
      ? padding.top + innerHeight / 2
      : padding.top + innerHeight - ((value - min) / span) * innerHeight;

  const coords = points.map((point, index) => ({
    point,
    cx: xAt(index),
    cy: yAt(point.value),
  }));
  const path = coords
    .map((coord, index) => `${index === 0 ? "M" : "L"}${coord.cx.toFixed(1)} ${coord.cy.toFixed(1)}`)
    .join(" ");
  const first = coords[0];
  const last = coords[coords.length - 1];

  return (
    <div className="min-w-0">
      <h3 className="text-ink text-sm font-medium">{title}</h3>
      <p className="text-ink-subtle mt-0.5 text-xs">{description}</p>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="text-ink-subtle mt-2 h-auto w-full"
        role="img"
        aria-label={`${title}，${unit}，共 ${points.length} 个数据点。${description}`}
      >
        <rect
          x={padding.left}
          y={padding.top}
          width={innerWidth}
          height={innerHeight}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.2}
        />

        {flat ? (
          <text x={padding.left - 6} y={yAt(max) + 3} textAnchor="end" fontSize="10" fill="currentColor">
            {max}
            {unit}
          </text>
        ) : (
          <>
            <line
              x1={padding.left}
              y1={yAt(max)}
              x2={padding.left + innerWidth}
              y2={yAt(max)}
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeDasharray="4 4"
            />
            <line
              x1={padding.left}
              y1={yAt(min)}
              x2={padding.left + innerWidth}
              y2={yAt(min)}
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeDasharray="4 4"
            />
            <text x={padding.left - 6} y={yAt(max) + 3} textAnchor="end" fontSize="10" fill="currentColor">
              {max}
              {unit}
            </text>
            <text x={padding.left - 6} y={yAt(min) + 3} textAnchor="end" fontSize="10" fill="currentColor">
              {min}
              {unit}
            </text>
          </>
        )}

        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="text-accent"
        />
        {coords.map((coord, index) => (
          <circle
            key={`${coord.point.label}-${index}`}
            cx={coord.cx}
            cy={coord.cy}
            r={3}
            fill="currentColor"
            className="text-accent"
          />
        ))}

        {first === undefined ? null : (
          <text x={first.cx} y={height - 8} textAnchor="start" fontSize="10" fill="currentColor">
            {first.point.label}
          </text>
        )}
        {points.length > 1 && last !== undefined ? (
          <text x={last.cx} y={height - 8} textAnchor="end" fontSize="10" fill="currentColor">
            {last.point.label}
          </text>
        ) : null}
      </svg>

      <ChartTable
        caption={`${title}数据表`}
        headers={["日期", `数值（${unit}）`]}
        rows={points.map((point) => [point.label, `${point.value}${unit}`])}
      />
    </div>
  );
}
