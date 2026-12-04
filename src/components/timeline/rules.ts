import {
  TIMELINE_DEFAULT_PAGE_SIZE,
  TIMELINE_TYPE_LABELS,
  TIMELINE_TYPES,
  type TimelineType,
} from "@/modules/timeline/schemas";

/**
 * 时间线页（T30）的纯规则层：解析 URL、拼链接、决定文案。
 *
 * 抽出来的理由只有一个——这些函数**不碰数据库也不碰 React**，可以被单测直接钉住。
 * 页面本身是服务端组件，错误分支（参数不合法 / 服务层 400）很难在 E2E 里造出来，
 * 所以判定逻辑放在这里，页面只负责"渲染它给的结果"。
 */

/** 时间线页路径（唯一出口，避免各组件各写一份字符串）。 */
export const TIMELINE_PAGE_PATH = "/timeline";

/**
 * 单类截断上限的**镜像**。
 *
 * 真值在 `src/server/services/timeline-service.ts` 的 `TYPE_ITEM_LIMIT`（200），
 * 但那个模块带 `import "server-only"`，展示层不能引；这里只用于文案，
 * 不参与任何取数判定，所以复制一份并加注释比引一条会毒化客户端依赖的边要安全。
 */
export const TIMELINE_TRUNCATION_LIMIT = 200;

/**
 * `?types=TASK&types=WORKOUT` / `?types=TASK,WORKOUT` → `["TASK","WORKOUT"]`。
 *
 * 两条与 API 契约对齐的约定：
 * - **两种写法都认**：表单复选框产生重复参数，API 契约是 csv，页面必须在两者之间做桥；
 * - **不做白名单过滤**：未知值（`?types=FOO`）原样返回，交给 schema 判 400 并触发
 *   "警告 + 默认查询"。静默丢掉未知值会让人以为筛选生效了，实际却看到全部类型。
 *
 * `undefined`（没传）与 `[]`（传了但是空，如 `?types=`）语义不同：前者表示"不筛选"，
 * 后者要当成非法（`types=` 在 API 里也是 400）。
 */
export function parseTypesParam(raw: string | string[] | undefined): string[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const values = Array.isArray(raw) ? raw : [raw];
  const parts = values
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => value !== "");
  return [...new Set(parts)];
}

/**
 * `page` 解析：正整数才认，其余（`0` / `-3` / `1.5` / `abc` / `007` / `1e3`）**一律当 1，且不告警**。
 *
 * 页码不是"用户填的业务数据"，是翻页按钮产生的机械参数：手改 URL 改坏了，
 * 弹一条黄色警告只会让人困惑（他并没做错什么业务操作），退回第一页就够了。
 * 与之相对，日期与类型是用户真的在筛选，非法就必须说。
 */
export function coercePage(raw: string | undefined): number {
  if (raw === undefined) {
    return 1;
  }
  const trimmed = raw.trim();
  if (!/^[1-9][0-9]*$/.test(trimmed)) {
    return 1;
  }
  const value = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(value) ? value : 1;
}

/** 时间线页的"当前筛选状态"：足以重建一条规范的 URL。 */
export type TimelineQueryState = {
  fromLocalDate?: string | undefined;
  toLocalDate?: string | undefined;
  types?: readonly TimelineType[] | undefined;
  pageSize?: number | undefined;
  page?: number | undefined;
};

/**
 * 由筛选状态重建 URL。
 *
 * 没有沿用 `searchParams` 的原始串：那样会把 `?foo=bar` 这类未知参数一路带进
 * 分页链接，而页面 schema 是 `.strict()`，一点垃圾参数就会让整页掉回默认值。
 * 这里只输出**页面认识的 5 个参数**，URL 因此是规范化的。
 *
 * `types` 用 `append` 而不是 `set`：`set` 会把 `?types=TASK&types=WORKOUT`
 * 压成 `?types=WORKOUT`，静默丢掉一个筛选条件。
 */
export function buildTimelineHref(state: TimelineQueryState): string {
  const params = new URLSearchParams();

  if (state.types !== undefined) {
    for (const type of state.types) {
      params.append("types", type);
    }
  }
  if (state.fromLocalDate !== undefined) {
    params.append("fromLocalDate", state.fromLocalDate);
  }
  if (state.toLocalDate !== undefined) {
    params.append("toLocalDate", state.toLocalDate);
  }
  // 默认值不写进 URL：`/timeline` 就该是"默认视图"的唯一地址
  if (state.pageSize !== undefined && state.pageSize !== TIMELINE_DEFAULT_PAGE_SIZE) {
    params.append("pageSize", String(state.pageSize));
  }
  if (state.page !== undefined && state.page > 1) {
    params.append("page", String(state.page));
  }

  const query = params.toString();
  return query === "" ? TIMELINE_PAGE_PATH : `${TIMELINE_PAGE_PATH}?${query}`;
}

/**
 * 由「实际生效的查询」+「实际生效的区间」拼出分页链接用的状态。
 *
 * **日期一律取 `range`（服务层算完的 `meta.fromLocalDate` / `meta.toLocalDate`），
 * 不用 `query` 上的同名可选字段**。原因是一个真实的翻页断链：
 * `listTimelineQuerySchema` 里 `fromLocalDate` / `toLocalDate` 都是「可选且无默认值」，
 * 首次访问 `/timeline` 时它们是 `undefined`，于是 `{ ...state, page: 2 }` 拼出来是
 * `/timeline?page=2`；服务端再按缺省规则把区间算成"最近 14 天"，`totalPages` 只有 1，
 * 第 2 页直接越界成空页——"第 1 页有 3 页可翻，点第 2 页却空了"。
 *
 * 取 `meta` 之后，每个分页链接都带显式区间，第 N 页的 `totalDays` / `totalPages`
 * 与第 1 页必然一致，因为分母来自 URL 而不是"这一次请求恰好用了什么默认值"。
 */
export function timelineStateFromRange(
  query: { types?: readonly TimelineType[] | undefined; pageSize: number },
  range: { fromLocalDate: string; toLocalDate: string },
): TimelineQueryState {
  return {
    fromLocalDate: range.fromLocalDate,
    toLocalDate: range.toLocalDate,
    types: query.types,
    pageSize: query.pageSize,
  };
}

/** 用户是否真的在做筛选（决定空态措辞，不参与取数）。 */export function hasTimelineFilters(query: {
  fromLocalDate?: string | undefined;
  toLocalDate?: string | undefined;
  types?: readonly TimelineType[] | undefined;
}): boolean {
  return (
    query.fromLocalDate !== undefined ||
    query.toLocalDate !== undefined ||
    query.types !== undefined
  );
}

/**
 * 空态标题。
 *
 * `pageSize` 参与文案：默认 14 天时输出「最近 14 天没有任何记录」（验收措辞），
 * 但 `?pageSize=31` 时若还写 14 就是假话，所以按实际天数说。
 */
export function emptyStateTitle(hasFilters: boolean, pageSize: number): string {
  return hasFilters ? "当前筛选下没有记录" : `最近 ${pageSize} 天没有任何记录`;
}

/** 空态说明：无筛选时告诉人"这里会出现什么"，有筛选时告诉人"怎么放宽"。 */
export function emptyStateDescription(hasFilters: boolean): string {
  return hasFilters
    ? "把日期范围放宽或换几种类型再试，也可以点「重置」回到默认视图。"
    : "任务、里程碑、工作日志、训练、学习、快速记录都会汇总到这里。";
}

/** 截断提示所需的最小输入（`TimelineMeta` 结构上满足它，不需要引服务层类型）。 */
export type TruncationSource = {
  truncatedTypes: readonly TimelineType[];
  truncatedWindowCounts: Partial<Record<TimelineType, number>>;
  windowFromLocalDate: string | null;
  windowToLocalDate: string | null;
};

export type TruncationLine = {
  type: TimelineType;
  /** 类型中文名（行首标签）。 */
  label: string;
  /** 整行文案，已含数量与（可能的）窗口区间。 */
  text: string;
};

/**
 * 每个被截断的类型生成一行。
 *
 * 三条刻意的取舍：
 * - **行序固定**按 `TIMELINE_TYPES`，不按 `truncatedTypes` 的返回顺序——否则同一份数据
 *   在两次请求间行序可能抖动，读屏与截图对比都会乱；
 * - **数量来自 `truncatedWindowCounts`**（窗口内精确总数）；万一缺失（理论上不该发生），
 *   就只写"仅显示最近 200 条"，不编一个数字；
 * - 窗口为 `null`（越界页）时**整段括号省掉**——越界页本来就没有窗口，
 *   硬拼一个区间出来就是造假。
 */
export function truncationLines(source: TruncationSource): TruncationLine[] {
  const truncated = new Set(source.truncatedTypes);
  const range =
    source.windowFromLocalDate === null || source.windowToLocalDate === null
      ? ""
      : `（${source.windowFromLocalDate} ~ ${source.windowToLocalDate}）`;

  return TIMELINE_TYPES.filter((type) => truncated.has(type)).map((type) => {
    const label = TIMELINE_TYPE_LABELS[type];
    const total = source.truncatedWindowCounts[type];
    const totalText = total === undefined ? "" : `，共 ${total} 条`;
    return {
      type,
      label,
      text: `${label}：仅显示最近 ${TIMELINE_TRUNCATION_LIMIT} 条${totalText}${range}`,
    };
  });
}
