import Link from "next/link";
import { DistributionBars } from "@/components/analytics/DistributionBars";
import { AnalysisPanel } from "@/components/diary/AnalysisPanel";
import { SyncPanel } from "@/components/diary/SyncPanel";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { addLocalDays, toLocalDate, weekdayOf, type LocalDate } from "@/lib/dates";
import { isAppError } from "@/lib/errors/app-error";
import type { DiaryAnalysisRunSummaryDto } from "@/modules/diary/dto";
import { DIARY_ANALYSIS_TYPE_LABELS } from "@/modules/diary/enums";
import { diaryEntriesQuerySchema } from "@/modules/diary/schemas";
import { requireOwner } from "@/server/auth/current-owner";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createDiaryQueryService } from "@/server/diary/query-service";
import { createOwnerContext } from "@/server/services/context";

/**
 * 日记洞察（PDS-3 / PDS-4）。
 *
 * 页面只读：统计来自本地镜像的明确字段，AI 报告需要先预览再确认。
 * Memos 仍是日记原文的唯一写入入口，本页不提供编辑。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(raw: string | string[] | undefined): string | undefined {
  if (typeof raw === "string") {
    return raw;
  }
  return raw?.[0];
}

function buildQuery(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const query: Record<string, string> = { limit: "30" };
  for (const key of ["from", "to", "tag", "q", "cursor"] as const) {
    const value = first(raw[key])?.trim();
    if (value !== undefined && value !== "") {
      query[key] = value;
    }
  }
  return query;
}

function withQuery(params: Record<string, string>, patch: Record<string, string | null>): string {
  const merged = new URLSearchParams(params);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      merged.delete(key);
    } else {
      merged.set(key, value);
    }
  }
  return `/diary?${merged.toString()}`;
}

function Heatmap({
  from,
  to,
  counts,
}: {
  from: string;
  to: string;
  counts: ReadonlyMap<string, number>;
}) {
  const cells: { date: string; count: number }[] = [];
  let cursor = from;
  for (let index = 0; index < 400; index += 1) {
    if (cursor > to) {
      break;
    }
    cells.push({ date: cursor, count: counts.get(cursor) ?? 0 });
    cursor = addLocalDays(cursor as LocalDate, 1);
  }
  const lead = cells.length === 0 ? 0 : (weekdayOf(cells[0]!.date as LocalDate) + 6) % 7;

  return (
    <div>
      <div className="grid grid-cols-7 gap-1" role="img" aria-label={`${from} 至 ${to} 的日记活跃度`}>
        {Array.from({ length: lead }, (_, index) => (
          <span key={`lead-${index}`} aria-hidden="true" />
        ))}
        {cells.map((cell) => (
          <span
            key={cell.date}
            title={`${cell.date}：${cell.count} 条`}
            className={
              cell.count === 0
                ? "bg-surface-muted aspect-square rounded-sm"
                : cell.count === 1
                  ? "bg-accent/25 aspect-square rounded-sm"
                  : cell.count <= 3
                    ? "bg-accent/55 aspect-square rounded-sm"
                    : "bg-accent aspect-square rounded-sm"
            }
          />
        ))}
      </div>
      <div className="text-ink-subtle mt-2 flex flex-wrap items-center gap-3 text-xs">
        <span>{from}</span>
        <span className="flex items-center gap-1">
          <span className="bg-surface-muted size-3 rounded-sm" /> 0
          <span className="bg-accent/25 ml-2 size-3 rounded-sm" /> 1
          <span className="bg-accent/55 ml-2 size-3 rounded-sm" /> 2-3
          <span className="bg-accent ml-2 size-3 rounded-sm" /> 4+
        </span>
        <span>{to}</span>
      </div>
    </div>
  );
}

function HistoryList({ items }: { items: readonly DiaryAnalysisRunSummaryDto[] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="还没有分析报告"
        description="先在右侧选择区间，生成预览并确认后即可得到第一份报告。"
      />
    );
  }
  return (
    <ul className="divide-border divide-y">
      {items.map((item) => (
        <li key={item.id} className="py-2.5">
          <Link href={`/diary/analysis/${item.id}`} className="hover:text-accent block">
            <p className="text-ink text-sm font-medium">{item.title || "未命名报告"}</p>
            <p className="text-ink-subtle mt-0.5 text-xs">
              {DIARY_ANALYSIS_TYPE_LABELS[item.analysisType]} · {item.periodStart} ~ {item.periodEnd} · 日记{" "}
              {item.memosCount} 条
              {item.wasTruncated ? " · 已截断" : ""}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function DiaryPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const raw = await searchParams;
  const ctx = createOwnerContext(owner.timezone);
  const today = toLocalDate(ctx.now, ctx.timeZone);
  const queryService = createDiaryQueryService();
  const status = await queryService.getStatus(ctx);

  const candidate = buildQuery(raw);
  const parsed = diaryEntriesQuerySchema.safeParse(candidate);
  const entriesQuery = parsed.success ? parsed.data : diaryEntriesQuerySchema.parse({ limit: "30" });
  const warning = parsed.success ? null : "筛选条件不合法，已按默认条件显示。";

  const [analytics, page] = await Promise.all([
    queryService.getAnalytics({ groupBy: "day" }, ctx),
    queryService.listEntries(entriesQuery, ctx),
  ]);

  let analyses: DiaryAnalysisRunSummaryDto[] = [];
  try {
    const list = await createDiaryAnalysisService().list({ limit: 8 }, ctx);
    analyses = list.items;
  } catch (error) {
    if (!isAppError(error)) {
      throw error;
    }
  }

  const counts = new Map(analytics.entriesByDay.map((item) => [item.localDate, item.count]));
  const tagItems = analytics.entriesByTag.map((item) => ({
    key: item.tag,
    label: item.tag,
    count: item.count,
  }));
  const domainItems = analytics.entriesByDomain.map((item) => ({
    key: item.domain,
    label: item.label,
    count: item.count,
  }));
  const filters = buildQuery(raw);

  return (
    <div className="space-y-6">
      <PageHeader
        title="日记洞察"
        description="Memos 只读镜像 + 确定性统计 + 受控 AI 分析。原文只在 Memos 中编辑，本页不写入任何日记。"
        actions={
          <Link
            href="/diary/analysis"
            className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            分析历史
          </Link>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="本地日记" value={status.memoCount} note="未删除的镜像条目" />
        <Stat label="已删除" value={status.deletedCount} note="Memos 中删除后标记" />
        <Stat
          label="区间活跃天"
          value={analytics.activeDays}
          note={`近 90 天共 ${analytics.totalEntries} 条`}
        />
        <Stat
          label="最近同步"
          value={status.lastIncrementalSyncAt === null ? "—" : status.lastIncrementalSyncAt.slice(0, 10)}
          note={status.lastErrorCode === null ? "无同步错误" : `最近错误：${status.lastErrorCode}`}
        />
      </div>

      {!status.syncEnabled || !status.configured ? (
        <div className="border-border bg-surface-muted/60 text-ink-muted rounded-lg border border-dashed px-4 py-3 text-sm leading-relaxed">
          {!status.syncEnabled
            ? "同步未启用：设置 MEMOS_SYNC_ENABLED=true 后可开始同步。连接测试仍可使用。"
            : "Memos 配置不完整：请检查 MEMOS_BASE_URL 与 MEMOS_PAT，然后在下方测试连接。"}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title="近 90 天活跃度" description="按日记所在本地日期计数；同一日期多条会累加。">
          {analytics.totalEntries === 0 ? (
            <EmptyState
              title="还没有本地日记"
              description="先在下方完成 Memos 连接测试与增量同步，统计与时间线才会出现数据。"
            />
          ) : (
            <Heatmap from={analytics.from} to={analytics.to} counts={counts} />
          )}
        </Card>
        <Card title="区间概览" description={`${analytics.from} ~ ${analytics.to}（时区 ${analytics.timeZone}）`}>
          <dl className="text-ink-muted grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-subtle text-xs">区间日记</dt>
              <dd className="text-ink mt-0.5 text-lg font-semibold tabular-nums">
                {analytics.totalEntries}
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle text-xs">活跃天</dt>
              <dd className="text-ink mt-0.5 text-lg font-semibold tabular-nums">
                {analytics.activeDays}
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle text-xs">最早记录</dt>
              <dd className="text-ink mt-0.5 text-sm tabular-nums">{analytics.firstEntryDate ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-subtle text-xs">最新记录</dt>
              <dd className="text-ink mt-0.5 text-sm tabular-nums">{analytics.lastEntryDate ?? "—"}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="标签分布" description="仅统计用户自己在 Memos 中写的标签，不做 AI 推断。">
          <DistributionBars
            title="按标签"
            description="同一篇日记可有多个标签，故合计可能大于日记数。"
            unit="篇"
            items={tagItems}
            emptyTitle="区间内没有标签"
            emptyDescription="在 Memos 中给日记加 #标签 后会出现在这里。"
          />
        </Card>
        <Card title="领域分布" description="来自明确标签映射；无标签的日记归入「未分类」。">
          <DistributionBars
            title="按领域（来源：用户标签）"
            description="每篇日记按第一个命中的领域标签计数一次。"
            unit="篇"
            items={domainItems}
            emptyTitle="区间内没有领域标签"
            emptyDescription="使用 #工作 #学习 #健身 等标签后即可统计。"
          />
        </Card>
      </div>

      <Card
        title="日记时间线"
        description="点击标题查看原文摘要与 Memos 深链；正文不在本页编辑。"
      >
        <form method="get" action="/diary" className="mb-4 grid gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">开始日期</span>
            <input
              type="date"
              name="from"
              defaultValue={filters.from ?? ""}
              className="border-border bg-surface text-ink min-h-11 w-full rounded-md border px-3 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">结束日期</span>
            <input
              type="date"
              name="to"
              defaultValue={filters.to ?? ""}
              className="border-border bg-surface text-ink min-h-11 w-full rounded-md border px-3 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">标签</span>
            <input
              type="text"
              name="tag"
              placeholder="如 工作"
              defaultValue={filters.tag ?? ""}
              className="border-border bg-surface text-ink min-h-11 w-full rounded-md border px-3 text-sm"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">关键词</span>
            <input
              type="text"
              name="q"
              defaultValue={filters.q ?? ""}
              className="border-border bg-surface text-ink min-h-11 w-full rounded-md border px-3 text-sm"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="bg-accent hover:bg-accent-hover inline-flex min-h-11 items-center rounded-md px-4 text-sm font-medium text-white"
            >
              筛选
            </button>
            <Link
              href="/diary"
              className="text-ink-muted hover:text-ink inline-flex min-h-11 items-center px-2 text-sm"
            >
              重置
            </Link>
          </div>
        </form>

        {warning === null ? null : (
          <p className="text-danger mb-3 text-sm">{warning}</p>
        )}

        {page.items.length === 0 ? (
          <EmptyState
            title="没有符合条件的日记"
            description="调整筛选条件，或先完成一次同步。"
          />
        ) : (
          <ul className="divide-border divide-y">
            {page.items.map((entry) => (
              <li key={entry.id} className="py-3">
                <Link href={`/diary/${entry.id}`} className="group block">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-ink-muted text-xs tabular-nums">{entry.localDate}</span>
                    {entry.tags.map((tag) => (
                      <span
                        key={tag}
                        className="bg-surface-muted text-ink-muted rounded px-1.5 py-0.5 text-xs"
                      >
                        #{tag}
                      </span>
                    ))}
                    {entry.attachmentCount === 0 ? null : (
                      <span className="text-ink-subtle text-xs">附件 {entry.attachmentCount}</span>
                    )}
                  </div>
                  <p className="text-ink group-hover:text-accent mt-1 text-sm leading-relaxed">
                    {entry.summary === "" ? "（无正文）" : entry.summary}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {page.nextCursor === null ? null : (
          <div className="mt-4">
            <Link
              href={withQuery(filters, { cursor: page.nextCursor })}
              className="border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
            >
              下一页
            </Link>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <SyncPanel syncEnabled={status.syncEnabled} configured={status.configured} memoCount={status.memoCount} />
        <Card title="最近分析" description={`共显示 ${analyses.length} 条，更多见分析历史。`}>
          <HistoryList items={analyses} />
        </Card>
      </div>

      <AnalysisPanel aiEnabled={status.aiEnabled} today={today} />
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: number | string; note: string }) {
  return (
    <div className="border-border bg-surface rounded-lg border p-4">
      <p className="text-ink-muted text-xs">{label}</p>
      <p className="text-ink mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-ink-subtle mt-1 text-xs leading-relaxed">{note}</p>
    </div>
  );
}
