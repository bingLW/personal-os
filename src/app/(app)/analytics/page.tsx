import Link from "next/link";
import { AnalyticsFilters } from "@/components/analytics/AnalyticsFilters";
import { CategoryBarChart } from "@/components/analytics/CategoryBarChart";
import { DistributionBars } from "@/components/analytics/DistributionBars";
import { LineChart } from "@/components/analytics/LineChart";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { isAppError } from "@/lib/errors/app-error";
import {
  ANALYTICS_DOMAIN_LABELS,
  ANALYTICS_RANGE_LABELS,
  analyticsQuerySchema,
  type AnalyticsQuery,
} from "@/modules/analytics/schemas";
import type { AnalyticsDto } from "@/modules/analytics/dto";
import { LEARNING_GOAL_STATUS_LABELS } from "@/modules/learning/schemas";
import {
  normalizeWeekStartsOn,
  WEEKDAY_LABELS,
} from "@/modules/review/rules/week";
import { requireOwner } from "@/server/auth/current-owner";
import { analyticsService } from "@/server/services/analytics-service";
import { createOwnerContext } from "@/server/services/context";

/**
 * 数据分析中心（Phase 2.1 A04–A07）。
 *
 * 口径原则（页面上也逐卡标注）：
 * - **区间事件**与**当前快照**分开写，绝不把当前状态分布说成历史趋势；
 * - 每个数字都能追到明细页；图表附数据表；
 * - 不出现综合分、健康度、完成率、工时占比；
 * - 图表按发生日期统计时，标题里明确写"按发生日期"。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type AnalyticsView =
  | { data: AnalyticsDto; query: AnalyticsQuery; warning: string | null; error: null }
  | { data: null; query: null; warning: null; error: string };

function first(raw: string | string[] | undefined): string | undefined {
  if (typeof raw === "string") {
    return raw;
  }
  return raw?.[0];
}

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** 只挑本页认识的 4 个参数，URL 上的其它键不参与 `.strict()` 校验。 */
function buildCandidateQuery(
  raw: Record<string, string | string[] | undefined>,
): Record<string, unknown> {
  const candidate: Record<string, unknown> = {};
  for (const key of ["range", "fromLocalDate", "toLocalDate", "domain"] as const) {
    const value = emptyToUndefined(first(raw[key]));
    if (value !== undefined) {
      candidate[key] = value;
    }
  }
  return candidate;
}

async function loadAnalyticsView(
  raw: Record<string, string | string[] | undefined>,
  timeZone: string,
  weekStartsOn: number,
): Promise<AnalyticsView> {
  const ctx = createOwnerContext(timeZone);
  const options = { weekStartsOn };
  const parsed = analyticsQuerySchema.safeParse(buildCandidateQuery(raw));

  let warning: string | null = null;
  if (!parsed.success) {
    // 日期类校验文案是中文且可指导用户；其它（如非法枚举）回落到通用提示。
    const issue = parsed.error.issues[0]?.message;
    const known = issue !== undefined && /日期|365/.test(issue) ? issue : "筛选条件不合法";
    warning = `${known}，已按默认条件（近 30 天、全部领域）显示。`;
  }
  let query: AnalyticsQuery = parsed.success ? parsed.data : analyticsQuerySchema.parse({});

  try {
    const data = await analyticsService.get(query, ctx, options);
    return { data, query, warning, error: null };
  } catch (error) {
    if (isAppError(error) && error.status === 400) {
      // 服务端的业务校验文案（如超长区间）比页面重新组织更准确，原样展示。
      warning = error.message;
      query = analyticsQuerySchema.parse({});
      const data = await analyticsService.get(query, ctx, options);
      return { data, query, warning, error: null };
    }
    return {
      data: null,
      query: null,
      warning: null,
      error:
        isAppError(error) && error.status === 503
          ? error.message
          : "统计数据加载失败，请稍后重试。",
    };
  }
}

function mmdd(localDate: string): string {
  return localDate.slice(5);
}

function weekLabels(weeks: readonly { weekStartLocalDate: string }[]): string[] {
  return weeks.map((week) => mmdd(week.weekStartLocalDate));
}

function KpiCard({
  label,
  value,
  unit,
  note,
  href,
}: {
  label: string;
  value: number;
  unit: string;
  note: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="border-border bg-surface hover:border-accent focus-visible:outline-accent block rounded-lg border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <p className="text-ink-muted text-xs">{label}</p>
      <p className="text-ink mt-1 text-2xl font-semibold tabular-nums">
        {value}
        <span className="text-ink-muted ml-1 text-sm font-normal">{unit}</span>
      </p>
      <p className="text-ink-subtle mt-1 text-xs leading-relaxed">{note}</p>
    </Link>
  );
}

function SectionTitle({ id, title, description }: { id: string; title: string; description: string }) {
  return (
    <div className="space-y-1">
      <h2 id={id} className="text-ink text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <p className="text-ink-muted text-sm leading-relaxed">{description}</p>
    </div>
  );
}

const TH_CLASS = "border-border text-ink-subtle border-b py-2 pr-3 text-xs font-medium";
const TD_CLASS = "border-border text-ink border-b py-2 pr-3 text-sm";

export default async function AnalyticsPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const view = await loadAnalyticsView(await searchParams, owner.timezone, owner.weekStartsOn);

  if (view.data === null) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="数据分析"
          description="按账户时区与周起始日，从真实记录汇总工作、健身、学习与跨领域活动。"
        />
        <Card title="统计数据加载失败">
          <p className="text-ink-muted text-sm leading-relaxed">{view.error}</p>
          <p className="text-ink-subtle mt-2 text-xs">
            这是服务端查询失败，不代表数据为 0。请稍后重试；若持续失败，请检查数据库连接。
          </p>
          <Link
            href="/analytics"
            className="border-border bg-surface text-ink mt-4 inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            重新加载
          </Link>
        </Card>
      </div>
    );
  }

  const { data, query, warning } = view;
  const { range, overview, work, fitness, learning, cross } = data;
  const weekStartLabel = WEEKDAY_LABELS[normalizeWeekStartsOn(range.weekStartsOn)];
  const showWork = data.domain === "all" || data.domain === "work";
  const showFitness = data.domain === "all" || data.domain === "fitness";
  const showLearning = data.domain === "all" || data.domain === "learning";
  const showCross = data.domain === "all";

  const domainLabel = ANALYTICS_DOMAIN_LABELS[data.domain];

  return (
    <div className="space-y-6">
      <PageHeader
        title="数据分析"
        description="按账户时区与周起始日，从真实记录汇总工作、健身、学习与跨领域活动；不提供综合评分，不上补缺失数据。"
      />

      <AnalyticsFilters
        rangeKey={query.range}
        fromLocalDate={range.fromLocalDate}
        toLocalDate={range.toLocalDate}
        domain={query.domain}
      />

      {warning === null ? null : (
        <p role="status" className="text-warning text-sm">
          {warning}
        </p>
      )}

      <div className="border-border bg-surface-muted/60 text-ink-muted flex flex-wrap gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-xs">
        <span>
          统计区间：{range.fromLocalDate} 至 {range.toLocalDate}（含首尾，共 {range.days} 天）
        </span>
        <span>口径：{ANALYTICS_RANGE_LABELS[range.key]}</span>
        <span>时区：{range.timeZone}</span>
        <span>周起始：{weekStartLabel}</span>
        <span>领域：{domainLabel}</span>
      </div>

      <section className="space-y-3" aria-labelledby="analytics-overview">
        <SectionTitle
          id="analytics-overview"
          title="总体概览"
          description="每张卡片都注明口径：区间内事件按发生时刻统计，当前快照与区间无关。点击卡片进入明细。"
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {showWork ? (
            <>
              <KpiCard
                label="活跃项目数"
                value={overview.activeProjects}
                unit="个"
                note="当前快照 · 未归档且状态非已完成/已归档"
                href="/work/projects"
              />
              <KpiCard
                label="区间内完成任务"
                value={overview.completedTasks}
                unit="个"
                note="区间事件 · 按 completedAt 落在区间内"
                href="/work/tasks?status=DONE"
              />
              <KpiCard
                label="逾期未完成任务"
                value={overview.overdueTasks}
                unit="个"
                note="当前快照 · 未归档、未终结且截止时间早于现在"
                href="/work/tasks"
              />
              <KpiCard
                label="未关闭 RAID"
                value={overview.openRaidItems}
                unit="条"
                note="当前快照 · 状态非已关闭/已接受"
                href="/work/raid"
              />
              <KpiCard
                label="区间内工作记录"
                value={overview.workLogs}
                unit="条"
                note="区间事件 · 仅记录条数，工作日志没有耗时字段"
                href="/work/work-logs"
              />
            </>
          ) : null}
          {showFitness ? (
            <>
              <KpiCard
                label="区间内训练次数"
                value={overview.workoutCount}
                unit="次"
                note="区间事件 · 按 occurredAt 统计训练会话"
                href="/fitness"
              />
              <KpiCard
                label="区间内训练总时长"
                value={overview.workoutMinutes}
                unit="分钟"
                note="区间事件 · 仅累加真实 durationMinutes"
                href="/fitness"
              />
            </>
          ) : null}
          {showLearning ? (
            <>
              <KpiCard
                label="区间内学习记录"
                value={overview.studySessions}
                unit="条"
                note="区间事件 · 按 occurredAt 统计学习记录"
                href="/learning"
              />
              <KpiCard
                label="区间内学习时长"
                value={overview.studyMinutes}
                unit="分钟"
                note="区间事件 · 仅累加 StudySession.durationMinutes"
                href="/learning"
              />
            </>
          ) : null}
        </div>
      </section>

      {showWork ? (
        <section className="space-y-3" aria-labelledby="analytics-work">
          <SectionTitle
            id="analytics-work"
            title="工作交付分析"
            description="项目与任务状态是当前快照；新建/完成趋势只统计落在所选区间内的事件。"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="项目状态分布（当前快照）" description="排除已归档项目（archivedAt 非空）。">
              <DistributionBars
                title="项目状态"
                description="统计当前未归档项目的状态数量。"
                unit="个"
                items={work.projectStatus}
                emptyDescription="还没有未归档项目。"
              />
            </Card>

            <Card
              title="任务趋势（按周 · 按发生日期）"
              description={`新建按 createdAt、完成按 completedAt 归周；周首日为${weekStartLabel}。逾期任务不并入完成数。`}
            >
              <CategoryBarChart
                title="新建与完成任务"
                description="每个柱是该周内落在所选区间的真实事件数。"
                unit="个"
                categories={weekLabels(work.taskCreatedWeekly)}
                series={[
                  {
                    key: "created",
                    label: "新建",
                    values: work.taskCreatedWeekly.map((week) => week.count),
                  },
                  {
                    key: "completed",
                    label: "完成",
                    values: work.taskCompletedWeekly.map((week) => week.count),
                  },
                ]}
                emptyDescription="所选区间内没有新建或完成任务。"
              />
            </Card>

            <Card title="任务状态分布（当前快照）" description="未归档任务按当前状态计数。">
              <DistributionBars
                title="任务状态"
                description="统计当前未归档任务的各状态数量。"
                unit="个"
                items={work.taskStatus}
                emptyDescription="还没有未归档任务。"
              />
            </Card>

            <Card
              title="里程碑概览"
              description="计划日期、预测日期、实际完成日期各自独立，不互相覆盖。"
            >
              <dl className="divide-border divide-y">
                <div className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <dt className="text-ink text-sm">区间内达成</dt>
                    <dd className="text-ink-subtle mt-0.5 text-xs">
                      完成日期（completedAt）落在所选区间
                    </dd>
                  </div>
                  <dd className="text-ink text-lg font-semibold tabular-nums">
                    {work.milestones.achievedInRange}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <dt className="text-ink text-sm">即将到期（当前）</dt>
                    <dd className="text-ink-subtle mt-0.5 text-xs">
                      未达成/未取消，计划日期晚于现在
                    </dd>
                  </div>
                  <dd className="text-ink text-lg font-semibold tabular-nums">
                    {work.milestones.upcoming}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <dt className="text-ink text-sm">已逾期（当前）</dt>
                    <dd className="text-ink-subtle mt-0.5 text-xs">
                      未达成/未取消，计划日期早于现在
                    </dd>
                  </div>
                  <dd className="text-ink text-lg font-semibold tabular-nums">
                    {work.milestones.overdue}
                  </dd>
                </div>
              </dl>
              <Link
                href="/work/milestones"
                className="text-accent mt-2 inline-flex min-h-11 items-center text-sm font-medium"
              >
                查看里程碑
              </Link>
            </Card>

            <Card title="RAID 类型分布（当前未关闭）" description="只统计未关闭事项。">
              <DistributionBars
                title="RAID 类型"
                description="未关闭 RAID 按类型计数。"
                unit="条"
                items={work.raidByType}
                emptyDescription="没有未关闭的 RAID 事项。"
              />
            </Card>

            <Card title="RAID 状态分布（当前快照）" description="包含已关闭与已接受的历史状态。">
              <DistributionBars
                title="RAID 状态"
                description="全部 RAID 按当前状态计数。"
                unit="条"
                items={work.raidByStatus}
                emptyDescription="还没有 RAID 事项。"
              />
            </Card>

            <Card
              title="未关闭 RISK 严重度分布"
              description="风险评分只适用于 Risk；这里直接统计 severity 原值，不套用评分模型。"
            >
              <DistributionBars
                title="RISK 严重度"
                description="未关闭 RISK 按严重度原值计数。"
                unit="条"
                items={work.raidOpenBySeverity}
                emptyDescription="没有未关闭的风险事项。"
              />
            </Card>

            <Card
              title="未关闭 RAID 老化"
              description="按 identifiedAt 到现在的天数分桶；只说明存在时长，不代表严重度。"
            >
              <DistributionBars
                title="RAID 老化"
                description="未关闭 RAID 按已识别天数分桶。"
                unit="条"
                items={work.raidAging}
                emptyDescription="没有未关闭的 RAID 事项。"
              />
            </Card>
          </div>
        </section>
      ) : null}

      {showFitness ? (
        <section className="space-y-3" aria-labelledby="analytics-fitness">
          <SectionTitle
            id="analytics-fitness"
            title="健身分析"
            description="次数与时长分开画：纵轴单位不同的数据不共用一张图。"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="每周训练次数（按发生日期）" description={`周首日为${weekStartLabel}。`}>
              <CategoryBarChart
                title="训练次数"
                description="每个柱是该周内真实训练会话数。"
                unit="次"
                categories={weekLabels(fitness.weekly)}
                series={[
                  { key: "workouts", label: "训练次数", values: fitness.weekly.map((week) => week.count) },
                ]}
                emptyDescription="所选区间内没有训练记录。"
              />
            </Card>

            <Card title="每周训练时长（按发生日期）" description="仅累加真实的 durationMinutes。">
              <CategoryBarChart
                title="训练时长"
                description="每个柱是该周内真实训练分钟数之和。"
                unit="分钟"
                categories={weekLabels(fitness.weekly)}
                series={[
                  { key: "minutes", label: "训练时长", values: fitness.weekly.map((week) => week.minutes) },
                ]}
                emptyDescription="所选区间内没有训练时长记录。"
              />
            </Card>

            <Card title="训练类型分布（区间内）" description="次数与时长分列，避免把不同量纲叠在一起。">
              {fitness.byType.every((type) => type.count === 0) ? (
                <EmptyState title="暂无数据" description="所选区间内没有训练记录。" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <caption className="sr-only">训练类型分布</caption>
                    <thead>
                      <tr>
                        <th scope="col" className={TH_CLASS}>
                          类型
                        </th>
                        <th scope="col" className={TH_CLASS}>
                          次数
                        </th>
                        <th scope="col" className={TH_CLASS}>
                          时长（分钟）
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {fitness.byType.map((type) => (
                        <tr key={type.key}>
                          <td className={TD_CLASS}>{type.label}</td>
                          <td className={`${TD_CLASS} tabular-nums`}>{type.count}</td>
                          <td className={`${TD_CLASS} tabular-nums`}>{type.minutes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="力量训练容量（区间内）"
              description="公式：Σ（重量 × 次数）；lb 按 1 lb = 0.45359237 kg 换算。"
            >
              {fitness.volume.includedSets === 0 && fitness.volume.excludedSets === 0 ? (
                <EmptyState
                  title="暂无数据"
                  description="所选区间内没有同时包含重量与次数的动作组。"
                />
              ) : (
                <dl className="divide-border divide-y">
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-ink text-sm">总容量</dt>
                    <dd className="text-ink text-lg font-semibold tabular-nums">
                      {fitness.volume.totalKg} kg
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-ink text-sm">纳入组数</dt>
                    <dd className="text-ink tabular-nums">{fitness.volume.includedSets}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="text-ink text-sm">未纳入组数（重量单位缺失）</dt>
                    <dd className="text-ink tabular-nums">{fitness.volume.excludedSets}</dd>
                  </div>
                </dl>
              )}
              <p className="text-ink-subtle mt-2 text-xs leading-relaxed">
                有氧/骑行组没有重量与次数，天然不计入容量；缺失单位的组不会猜测换算。
              </p>
            </Card>
          </div>

          <Card
            title="身体指标趋势（按测量日期）"
            description="每个指标与单位单独成图，kg / % / cm 绝不共用纵轴；缺失日期不补点、不插值。"
          >
            {fitness.bodyMetrics.length === 0 ? (
              <EmptyState
                title="暂无数据"
                description="所选区间内没有身体指标记录。"
                action={
                  <Link href="/fitness/metrics" className="text-accent text-sm font-medium">
                    去记录身体指标
                  </Link>
                }
              />
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                {fitness.bodyMetrics.map((series) => (
                  <LineChart
                    key={series.key}
                    title={`${series.label}（${series.unit}）`}
                    description={`按 measuredAt 落在所选区间的真实测量值。`}
                    unit={series.unit}
                    points={series.points.map((point) => ({
                      label: mmdd(point.localDate),
                      value: point.value,
                    }))}
                  />
                ))}
              </div>
            )}
          </Card>
        </section>
      ) : null}

      {showLearning ? (
        <section className="space-y-3" aria-labelledby="analytics-learning">
          <SectionTitle
            id="analytics-learning"
            title="学习分析"
            description="时长只来自 StudySession.durationMinutes；归档目标的记录继续按历史归属统计。"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="每周学习时长（按发生日期）" description={`周首日为${weekStartLabel}。`}>
              <CategoryBarChart
                title="学习时长"
                description="每个柱是该周内真实学习分钟数之和。"
                unit="分钟"
                categories={weekLabels(learning.weekly)}
                series={[
                  { key: "minutes", label: "学习时长", values: learning.weekly.map((week) => week.minutes) },
                ]}
                emptyDescription="所选区间内没有学习记录。"
              />
            </Card>

            <Card title="每周学习记录数（按发生日期）" description="记录条数与时长分开统计。">
              <CategoryBarChart
                title="学习记录数"
                description="每个柱是该周内真实学习记录条数。"
                unit="条"
                categories={weekLabels(learning.weekly)}
                series={[
                  { key: "sessions", label: "学习记录", values: learning.weekly.map((week) => week.count) },
                ]}
                emptyDescription="所选区间内没有学习记录。"
              />
            </Card>

            <Card title="按目标分布（区间内）" description="未关联目标的记录单列为「未归属目标」，不会被丢弃。">
              {learning.byGoal.length === 0 ? (
                <EmptyState title="暂无数据" description="所选区间内没有学习记录。" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <caption className="sr-only">区间内按学习目标分布</caption>
                    <thead>
                      <tr>
                        <th scope="col" className={TH_CLASS}>
                          目标
                        </th>
                        <th scope="col" className={TH_CLASS}>
                          时长（分钟）
                        </th>
                        <th scope="col" className={TH_CLASS}>
                          记录数
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {learning.byGoal.map((goal) => (
                        <tr key={goal.key}>
                          <td className={TD_CLASS}>
                            {goal.title}
                            {goal.archived ? (
                              <span className="text-ink-subtle ml-1 text-xs">（已归档）</span>
                            ) : null}
                          </td>
                          <td className={`${TD_CLASS} tabular-nums`}>{goal.minutes}</td>
                          <td className={`${TD_CLASS} tabular-nums`}>{goal.sessions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title="学习目标状态分布（当前快照）" description="包含已归档目标。">
              <DistributionBars
                title="目标状态"
                description="全部学习目标按当前状态计数。"
                unit="个"
                items={learning.goalStatus}
                emptyDescription="还没有学习目标。"
              />
            </Card>
          </div>

          <Card title="目标累计学习（全量历史）" description="不受所选区间影响；用于了解每个目标的累计投入。">
            {learning.goalTotals.length === 0 ? (
              <EmptyState title="暂无数据" description="还没有学习目标或学习记录。" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">学习目标累计时长与记录数</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={TH_CLASS}>
                        目标
                      </th>
                      <th scope="col" className={TH_CLASS}>
                        状态
                      </th>
                      <th scope="col" className={TH_CLASS}>
                        累计时长（分钟）
                      </th>
                      <th scope="col" className={TH_CLASS}>
                        累计记录数
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {learning.goalTotals.map((goal) => (
                      <tr key={goal.key}>
                        <td className={TD_CLASS}>{goal.title}</td>
                        <td className={TD_CLASS}>
                          {LEARNING_GOAL_STATUS_LABELS[
                            goal.status as keyof typeof LEARNING_GOAL_STATUS_LABELS
                          ] ?? "未归属目标"}
                        </td>
                        <td className={`${TD_CLASS} tabular-nums`}>{goal.minutes}</td>
                        <td className={`${TD_CLASS} tabular-nums`}>{goal.sessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>
      ) : null}

      {showCross ? (
        <section className="space-y-3" aria-labelledby="analytics-cross">
          <SectionTitle
            id="analytics-cross"
            title="跨领域活动"
            description="这里比较的是活动记录条数，不是时间投入；训练与学习时长各自单独成图。"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card
              title="每周活动记录数（按发生日期）"
              description={`工作日志、训练、学习的记录条数；周首日为${weekStartLabel}。`}
            >
              <CategoryBarChart
                title="活动记录数"
                description="三条系列都是记录条数，单位一致；不能解读为时间占比。"
                unit="条"
                categories={weekLabels(cross.weekly)}
                series={[
                  { key: "workLogs", label: "工作日志", values: cross.weekly.map((week) => week.workLogs) },
                  { key: "workouts", label: "训练", values: cross.weekly.map((week) => week.workouts) },
                  { key: "studies", label: "学习", values: cross.weekly.map((week) => week.studySessions) },
                ]}
                emptyDescription="所选区间内没有工作、训练或学习记录。"
              />
            </Card>

            <Card title="每周训练时长（按发生日期）" description="仅训练，单位分钟。">
              <CategoryBarChart
                title="训练时长"
                description="每个柱是该周真实训练分钟数。"
                unit="分钟"
                categories={weekLabels(cross.weekly)}
                series={[
                  { key: "workoutMinutes", label: "训练时长", values: cross.weekly.map((week) => week.workoutMinutes) },
                ]}
                emptyDescription="所选区间内没有训练时长记录。"
              />
            </Card>

            <Card title="每周学习时长（按发生日期）" description="仅学习，单位分钟。">
              <CategoryBarChart
                title="学习时长"
                description="每个柱是该周真实学习分钟数。"
                unit="分钟"
                categories={weekLabels(cross.weekly)}
                series={[
                  { key: "studyMinutes", label: "学习时长", values: cross.weekly.map((week) => week.studyMinutes) },
                ]}
                emptyDescription="所选区间内没有学习时长记录。"
              />
            </Card>

            <Card title="关于「时间分配」" description="为什么这里没有工作/健身/学习时间占比图。">
              <p className="text-ink-muted text-sm leading-relaxed">
                当前系统只有训练与学习的真实时长字段，工作日志没有耗时记录。把「工作日志条数」当成工作
                时间与训练/学习时长放在一张图里，会制造一个并不存在的工时口径。因此本页只比较记录条数，
                不绘制时间分配；如未来需要工作时间分析，应单独增加工时记录机制。
              </p>
            </Card>
          </div>
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="analytics-diary">
        <SectionTitle
          id="analytics-diary"
          title="日记洞察"
          description="日记统计与受控 AI 分析在独立页面，口径与本页分开：日记按 Memos 本地日期计数。"
        />
        <Card
          title="日记活跃度与受控分析"
          description="查看近 90 天日记活跃度、标签分布，以及需要先预览再确认的 AI 报告。"
        >
          <Link
            href="/diary"
            className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            打开日记洞察
          </Link>
        </Card>
      </section>
    </div>
  );
}
