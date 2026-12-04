import Link from "next/link";
import { DeleteMetricButton } from "@/components/fitness/DeleteMetricButton";
import { MetricForm } from "@/components/fitness/MetricForm";
import { TrendChart } from "@/components/fitness/TrendChart";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { cx } from "@/lib/cx";
import { toLocalDate } from "@/lib/dates";
import type { BodyMetricDto } from "@/modules/fitness/dto";
import {
  BODY_METRIC_TYPES,
  BODY_METRIC_TYPE_LABELS,
  DEFAULT_BODY_METRIC_UNITS,
  listBodyMetricsQuerySchema,
  type BodyMetricType,
} from "@/modules/fitness/schemas";
import { requireOwner } from "@/server/auth/current-owner";
import { bodyMetricService } from "@/server/services/body-metric-service";
import { createOwnerContext } from "@/server/services/context";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function flattenSearchParams(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

function isBodyMetricType(value: string | undefined): value is BodyMetricType {
  return value !== undefined && (BODY_METRIC_TYPES as readonly string[]).includes(value);
}

function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default async function MetricsPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listBodyMetricsQuerySchema.safeParse(flat);
  const query = parsed.success ? parsed.data : listBodyMetricsQuerySchema.parse({});

  // 列表始终展示全部指标；`metricType` 只控制趋势折线看哪一种。
  const result = await bodyMetricService.list(
    { page: query.page, pageSize: query.pageSize },
    ctx,
  );
  const trendType: BodyMetricType = isBodyMetricType(flat.metricType) ? flat.metricType : "WEIGHT";
  const trend = await bodyMetricService.trend(trendType, ctx);
  const todayLocalDate = toLocalDate(ctx.now, owner.timezone);
  const trendUnit =
    result.items.find((metric) => metric.metricType === trendType)?.unit ??
    DEFAULT_BODY_METRIC_UNITS[trendType];

  const columns: readonly DataTableColumn<BodyMetricDto>[] = [
    {
      key: "date",
      header: "日期",
      className: "whitespace-nowrap",
      render: (metric) => (
        <span className="text-ink text-sm font-medium">{metric.measuredLocalDate}</span>
      ),
    },
    {
      key: "type",
      header: "指标",
      render: (metric) => (
        <StatusBadge tone="info">
          {BODY_METRIC_TYPE_LABELS[metric.metricType] ?? metric.metricType}
        </StatusBadge>
      ),
    },
    {
      key: "value",
      header: "数值",
      className: "whitespace-nowrap",
      render: (metric) => (
        <span className="text-ink text-sm">
          {formatValue(metric.value)} {metric.unit}
        </span>
      ),
    },
    {
      key: "method",
      header: "方式",
      className: "text-ink-muted whitespace-nowrap",
      render: (metric) => metric.method ?? "—",
    },
    {
      key: "actions",
      header: "操作",
      className: "whitespace-nowrap",
      render: (metric) => (
        <DeleteMetricButton
          metric={{
            id: metric.id,
            measuredLocalDate: metric.measuredLocalDate,
            label: `${BODY_METRIC_TYPE_LABELS[metric.metricType] ?? metric.metricType} ${formatValue(metric.value)} ${metric.unit}`,
          }}
        />
      ),
    },
  ];

  function pageHref(page: number): string {
    const params = new URLSearchParams();
    if (flat.metricType !== undefined && flat.metricType !== "") {
      params.set("metricType", flat.metricType);
    }
    params.set("page", String(page));
    return `/fitness/metrics?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="身体指标"
        description="记录体重 / 体脂 / 围度等指标，并按类型查看时间趋势（原生 SVG）。"
        actions={
          <Link
            href="/fitness"
            className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            训练记录
          </Link>
        }
      />

      <Card title="记录指标" description="类型切换会自动带出推荐单位，可手动修改。">
        <MetricForm todayLocalDate={todayLocalDate} />
      </Card>

      <Card
        title={`${BODY_METRIC_TYPE_LABELS[trendType]}趋势`}
        description="按测量日期升序排列；没有数据时显示「暂无数据」。"
      >
        <div className="space-y-4">
          <nav aria-label="指标类型" className="flex flex-wrap gap-2">
            {BODY_METRIC_TYPES.map((type) => {
              const active = type === trendType;
              return (
                <Link
                  key={type}
                  href={`/fitness/metrics?metricType=${type}`}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-border bg-surface text-ink-muted",
                  )}
                >
                  {BODY_METRIC_TYPE_LABELS[type]}
                </Link>
              );
            })}
          </nav>

          <TrendChart points={trend} unit={trendUnit} />
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="text-ink text-base font-semibold">指标记录</h2>

        {parsed.success ? null : (
          <p role="status" className="text-warning text-sm">
            筛选参数不合法，已显示默认列表。
          </p>
        )}

        <DataTable
          columns={columns}
          rows={result.items}
          rowKey={(metric) => metric.id}
          caption="身体指标列表"
          meta={result.meta}
          pageHref={pageHref}
          renderMobileCard={(metric) => (
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink text-sm">
                  {formatValue(metric.value)} <span className="text-ink-muted">{metric.unit}</span>
                </p>
                <StatusBadge tone="info">
                  {BODY_METRIC_TYPE_LABELS[metric.metricType] ?? metric.metricType}
                </StatusBadge>
              </div>

              <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt>日期</dt>
                <dd className="text-ink">{metric.measuredLocalDate}</dd>
                <dt>方式</dt>
                <dd className="text-ink min-w-0 break-words">{metric.method ?? "—"}</dd>
              </dl>

              <div>
                <DeleteMetricButton
                  metric={{
                    id: metric.id,
                    measuredLocalDate: metric.measuredLocalDate,
                    label: `${BODY_METRIC_TYPE_LABELS[metric.metricType] ?? metric.metricType} ${formatValue(metric.value)} ${metric.unit}`,
                  }}
                />
              </div>
            </div>
          )}
          emptyState={
            <EmptyState
              title="暂无指标"
              description={
                result.meta.total === 0
                  ? "还没有身体指标记录。用上面的「记录指标」添加第一条。"
                  : "当前页没有数据，试试回到第一页。"
              }
            />
          }
        />
      </section>
    </div>
  );
}
