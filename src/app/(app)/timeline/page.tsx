import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { TimelineDay } from "@/components/timeline/TimelineDay";
import { TimelineFilters } from "@/components/timeline/TimelineFilters";
import { TimelineTruncationNotice } from "@/components/timeline/TimelineTruncationNotice";
import {
  buildTimelineHref,
  coercePage,
  emptyStateDescription,
  emptyStateTitle,
  hasTimelineFilters,
  parseTypesParam,
  timelineStateFromRange,
} from "@/components/timeline/rules";
import { isAppError } from "@/lib/errors/app-error";
import {
  listTimelineQuerySchema,
  TIMELINE_TYPES,
  type ListTimelineQuery,
} from "@/modules/timeline/schemas";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import {
  timelineService,
  type TimelineMeta,
  type TimelineResult,
} from "@/server/services/timeline-service";

/**
 * 时间线页（T30）。
 *
 * 数据怎么取：**服务端组件直接调服务层**，不发自请求。
 * 页面已经是 `force-dynamic`，再绕一圈 HTTP 只会多一次 JSON 序列化 + 一次鉴权，
 * 而少掉的正是"响应体在视图层丢失 `null` 语义"这类跨层误解。
 *
 * 筛选状态放哪：**URL**。日期与类型都进 `searchParams`，页面自身零客户端状态，
 * 于是"刷新不丢筛选""能贴链接""分页链接自然带上筛选"三件事同时成立。
 *
 * 错误分两类，处置不同：
 * 1. `safeParse` 失败（URL 被手改坏）→ 警告 + 完全默认的查询（连 `page` 也回到 1，
 *    不做"部分保留"，否则用户看到的是半个筛选条件，更难解释）；
 * 2. 服务层抛 `AppError` 400（区间倒挂、超过 92 天等 schema 校验不到的业务规则）→
 *    警告文案**直接渲染服务端 `message` 原文**，再用默认查询重查一次。
 *    其余错误照常往上抛（不能把 500 吞成空列表）。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** 同名多值只取第一个（本页唯一的真多值参数是 `types`，它单独走 `parseTypesParam`）。 */
function first(raw: string | string[] | undefined): string | undefined {
  if (typeof raw === "string") {
    return raw;
  }
  return raw?.[0];
}

/**
 * 空串等于"没填"。
 *
 * 这不是"静默丢参数"：原生 `type="date"` 输入框被清空后提交的就是 `fromLocalDate=`，
 * 把它当非法值报 400 只会让"清掉日期再筛选"这个最普通的操作失败。
 */
function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * 从 `searchParams` 拼出 schema 的入参。
 *
 * 只挑本页认识的 5 个参数：URL 上的其它键（跟踪参数、历史遗留）不会让 `.strict()` 报错，
 * 也就不会把用户正常的筛选条件一起打回默认值。
 */
function buildCandidateQuery(
  raw: Record<string, string | string[] | undefined>,
): Record<string, unknown> {
  const candidate: Record<string, unknown> = {
    page: coercePage(emptyToUndefined(first(raw.page))),
  };

  const from = emptyToUndefined(first(raw.fromLocalDate));
  if (from !== undefined) {
    candidate.fromLocalDate = from;
  }
  const to = emptyToUndefined(first(raw.toLocalDate));
  if (to !== undefined) {
    candidate.toLocalDate = to;
  }
  const pageSize = emptyToUndefined(first(raw.pageSize));
  if (pageSize !== undefined) {
    candidate.pageSize = pageSize;
  }

  const types = parseTypesParam(raw.types);
  if (types !== undefined) {
    // 空数组 join 出空串 → schema 判非法 → 走"警告 + 默认"，与 API 对 `?types=` 的 400 对齐
    candidate.types = types.join(",");
  }

  return candidate;
}

type TimelineView = {
  result: TimelineResult;
  query: ListTimelineQuery;
  warning: string | null;
};

/** 取数（含两级降级）。抽成函数是为了让 `page` 的主体只剩渲染。 */
async function loadTimelineView(
  raw: Record<string, string | string[] | undefined>,
  timeZone: string,
): Promise<TimelineView> {
  const ctx = createOwnerContext(timeZone);
  const parsed = listTimelineQuerySchema.safeParse(buildCandidateQuery(raw));

  let warning: string | null = parsed.success
    ? null
    : "筛选条件不合法，已按默认条件（最近 14 天、全部类型）显示。";
  let query: ListTimelineQuery = parsed.success ? parsed.data : listTimelineQuerySchema.parse({});

  try {
    return { result: await timelineService.list(query, ctx), query, warning };
  } catch (error) {
    if (isAppError(error) && error.status === 400) {
      // 服务端的校验文案比这里重新组织的更准确（例如「时间线区间最多 92 天」），原样用
      warning = error.message;
      query = listTimelineQuerySchema.parse({});
      return { result: await timelineService.list(query, ctx), query, warning };
    }
    throw error;
  }
}

const PAGER_LINK_CLASS =
  "border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3";
const PAGER_DISABLED_CLASS =
  "border-border text-ink-subtle inline-flex min-h-11 items-center rounded-md border px-3 opacity-50";

/**
 * 以"天"为单位的分页条（T30）。
 *
 * **只读 `meta.totalDays` / `meta.page` / `meta.totalPages`**，绝不用 `days.length`：
 * `days.length` 是"这一页里有内容的天数"，而分页基线是"区间总天数"——两个不同基线的
 * 数字一相减就是错的分页。越界页 `days` 为空但 `totalPages` 仍然有效，正是因为分母
 * 不来自 `days`。
 *
 * 形状照抄学习页的 `GoalPager`（那是页面内私有函数，不 export 也不可 import）。
 */
function DayPager({
  meta,
  hrefFor,
}: {
  meta: TimelineMeta;
  hrefFor: (page: number) => string;
}) {
  const hasPages = meta.totalPages > 1;
  const summary = hasPages
    ? `共 ${meta.totalDays} 天 · 第 ${meta.page} / ${meta.totalPages} 页`
    : `共 ${meta.totalDays} 天`;

  if (!hasPages && meta.page <= 1) {
    return null;
  }

  return (
    <nav
      aria-label="时间线分页"
      className="border-border text-ink-muted flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm"
    >
      <span>{summary}</span>
      <div className="flex gap-2">
        {meta.page > 1 ? (
          <Link href={hrefFor(meta.page - 1)} className={PAGER_LINK_CLASS} rel="prev">
            上一页
          </Link>
        ) : (
          <span aria-disabled="true" className={PAGER_DISABLED_CLASS}>
            上一页
          </span>
        )}
        {meta.page < meta.totalPages ? (
          <Link href={hrefFor(meta.page + 1)} className={PAGER_LINK_CLASS} rel="next">
            下一页
          </Link>
        ) : (
          <span aria-disabled="true" className={PAGER_DISABLED_CLASS}>
            下一页
          </span>
        )}
      </div>
    </nav>
  );
}

export default async function TimelinePage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const { result, query, warning } = await loadTimelineView(await searchParams, owner.timezone);
  const { days, meta } = result;

  // 分页链接的区间取 `meta`（服务层算完的实际区间），不取 `query` 上的可选字段：
  // 首次访问时 `query.fromLocalDate` 是 undefined，用它拼出 `/timeline?page=2`
  // 会让第 2 页按"最近 14 天"重算而越界成空页。
  const state = timelineStateFromRange(query, meta);

  const filtered = hasTimelineFilters(query);
  // 页码越界（`page > totalPages`）与"这个区间真的没记录"是两种空：
  // 前者说"最近 14 天没有任何记录"就是假话——记录可能在，只是不在这一页。
  const pageOutOfRange = meta.page > meta.totalPages;

  return (
    <div className="space-y-6">
      <PageHeader
        title="时间线"
        description="按日期汇总任务、里程碑、工作日志、训练、学习与快速记录；默认最近 14 天，以天为单位分页。"
      />

      <TimelineFilters
        selectedTypes={query.types ?? TIMELINE_TYPES}
        fromLocalDate={meta.fromLocalDate}
        toLocalDate={meta.toLocalDate}
        pageSize={meta.pageSize}
      />

      {warning === null ? null : (
        <p role="status" className="text-warning text-sm">
          {warning}
        </p>
      )}

      <TimelineTruncationNotice meta={meta} />

      {days.length === 0 ? (
        pageOutOfRange ? (
          <EmptyState
            title="这一页没有记录"
            description={`当前区间共 ${meta.totalPages} 页，第 ${meta.page} 页已经越界。`}
            action={
              <Link
                href={buildTimelineHref({ ...state, page: 1 })}
                className={PAGER_LINK_CLASS}
              >
                回到第一页
              </Link>
            }
          />
        ) : (
          <EmptyState
            title={emptyStateTitle(filtered, meta.pageSize)}
            description={emptyStateDescription(filtered)}
          />
        )
      ) : (
        <div className="space-y-4">
          {days.map((day) => (
            <TimelineDay key={day.localDate} day={day} timeZone={owner.timezone} />
          ))}
        </div>
      )}

      <DayPager meta={meta} hrefFor={(page) => buildTimelineHref({ ...state, page })} />
    </div>
  );
}
