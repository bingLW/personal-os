import { EmptyState } from "@/components/ui/EmptyState";

export type TrendPoint = {
  localDate: string;
  value: number;
};

export type TrendChartProps = {
  points: readonly TrendPoint[];
  /** 单位，仅用于坐标轴标签 */
  unit: string;
};

/**
 * 单指标趋势折线（T26）。
 *
 * 刻意用**原生 SVG**，不引入任何图表库（决策 D8）。无数据时显示「暂无数据」。
 * 视图坐标固定为 320×180，`w-full` 自适应容器宽度，移动端不会横向溢出。
 */
export function TrendChart({ points, unit }: TrendChartProps) {
  if (points.length === 0) {
    return <EmptyState title="暂无数据" description="记录该指标后，这里会显示趋势。" />;
  }

  const width = 320;
  const height = 180;
  const padding = { top: 16, right: 16, bottom: 28, left: 48 };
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

  const line = coords
    .map((coord, index) => `${index === 0 ? "M" : "L"}${coord.cx.toFixed(1)} ${coord.cy.toFixed(1)}`)
    .join(" ");

  const first = coords[0];
  const last = coords[coords.length - 1];

  return (
    <div className="min-w-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="text-ink-subtle h-auto w-full"
        role="img"
        aria-label={`趋势图，共 ${points.length} 个数据点`}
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
          d={line}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="text-accent"
        />

        {coords.map((coord, index) => (
          <circle
            key={`${coord.point.localDate}-${index}`}
            cx={coord.cx}
            cy={coord.cy}
            r={3}
            fill="currentColor"
            className="text-accent"
          />
        ))}

        {points.length === 1 ? (
          first === undefined ? null : (
            <text
              x={first.cx}
              y={height - 8}
              textAnchor="middle"
              fontSize="10"
              fill="currentColor"
            >
              {first.point.localDate.slice(5)}
            </text>
          )
        ) : (
          <>
            {first === undefined ? null : (
              <text x={first.cx} y={height - 8} textAnchor="start" fontSize="10" fill="currentColor">
                {first.point.localDate.slice(5)}
              </text>
            )}
            {last === undefined ? null : (
              <text x={last.cx} y={height - 8} textAnchor="end" fontSize="10" fill="currentColor">
                {last.point.localDate.slice(5)}
              </text>
            )}
          </>
        )}
      </svg>
      <p className="text-ink-subtle mt-1 text-xs">共 {points.length} 个数据点</p>
    </div>
  );
}
