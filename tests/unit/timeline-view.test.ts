import { describe, expect, it } from "vitest";
import {
  buildTimelineHref,
  coercePage,
  emptyStateTitle,
  hasTimelineFilters,
  parseTypesParam,
  timelineStateFromRange,
  TIMELINE_PAGE_PATH,
  truncationLines,
} from "@/components/timeline/rules";

/**
 * 时间线页（T30）的纯规则回归网。
 *
 * **这 7 例不是 T30 的验收证据**——它们只钉住 `rules.ts` 里的纯函数，
 * 页面是否真的渲染出时间线要靠 E2E 与人工核对。放在这里是为了让
 * "URL 解析 / 链接拼装 / 文案选择"这三类最容易悄悄退化的逻辑有个廉价的安全网。
 */
describe("时间线 UI 规则", () => {
  it("parseTypesParam：重复参数、csv、混写都认，未知值原样保留交给 schema", () => {
    expect(parseTypesParam(["TASK", "WORKOUT"])).toEqual(["TASK", "WORKOUT"]);
    expect(parseTypesParam("TASK,WORKOUT")).toEqual(["TASK", "WORKOUT"]);
    expect(parseTypesParam(["TASK", "WORKOUT,STUDY"])).toEqual(["TASK", "WORKOUT", "STUDY"]);
    expect(parseTypesParam([" TASK ", "TASK"])).toEqual(["TASK"]);
    // 关键：未知值不许被静默丢弃，否则用户以为筛选生效了却看到全部类型
    expect(parseTypesParam(["TASK", "FOO"])).toEqual(["TASK", "FOO"]);
    expect(parseTypesParam("foo")).toEqual(["foo"]);
  });

  it("parseTypesParam：没传是 undefined，传了空值则是空数组（交给 schema 判 400）", () => {
    expect(parseTypesParam(undefined)).toBeUndefined();
    expect(parseTypesParam("")).toEqual([]);
    expect(parseTypesParam(["", "  "])).toEqual([]);
  });

  it("coercePage：非正整数一律当 1，正整数原样", () => {
    expect(coercePage(undefined)).toBe(1);
    expect(coercePage("3")).toBe(3);
    expect(coercePage(" 12 ")).toBe(12);
    for (const bad of ["0", "-3", "1.5", "abc", "007", "1e3", "", " "]) {
      expect(coercePage(bad)).toBe(1);
    }
  });

  it("buildTimelineHref：types 用重复参数（append 而非 set），默认值不写进 URL", () => {
    const href = buildTimelineHref({
      types: ["TASK", "CAPTURE"],
      fromLocalDate: "2026-10-01",
      toLocalDate: "2026-10-31",
      page: 2,
    });
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));

    expect(href.startsWith(`${TIMELINE_PAGE_PATH}?`)).toBe(true);
    // set 会把它压成一条，append 才是两条
    expect(params.getAll("types")).toEqual(["TASK", "CAPTURE"]);
    expect(params.getAll("fromLocalDate")).toEqual(["2026-10-01"]);
    expect(params.get("page")).toBe("2");

    // 默认视图 / 第 1 页 / 默认每页天数都该收敛成裸路径
    expect(buildTimelineHref({})).toBe(TIMELINE_PAGE_PATH);
    expect(buildTimelineHref({ page: 1, pageSize: 14 })).toBe(TIMELINE_PAGE_PATH);
    // 非默认 pageSize 要保留，否则换类型时分页大小被静默改回默认
    expect(buildTimelineHref({ pageSize: 31, page: 1 })).toBe(
      `${TIMELINE_PAGE_PATH}?pageSize=31`,
    );
  });

  it("空态：有筛选 / 无筛选两套措辞，无筛选时天数按实际 pageSize 说", () => {
    expect(emptyStateTitle(false, 14)).toBe("最近 14 天没有任何记录");
    expect(emptyStateTitle(false, 31)).toBe("最近 31 天没有任何记录");
    expect(emptyStateTitle(true, 14)).toBe("当前筛选下没有记录");
    expect(hasTimelineFilters({})).toBe(false);
    expect(hasTimelineFilters({ types: ["TASK"] })).toBe(true);
    expect(hasTimelineFilters({ fromLocalDate: "2026-10-01" })).toBe(true);
  });

  it("timelineStateFromRange：日期取实际区间（meta），翻页链接因此不会丢 from/to", () => {
    // B1 的现场：默认视图下 query 的 from/to 都是 undefined，
    // 直接塞进链接会拼出 `/timeline?page=2`，服务端按"最近 14 天"重算 → totalPages=1 → 第 2 页空白
    const state = timelineStateFromRange(
      { types: undefined, pageSize: 14 },
      { fromLocalDate: "2026-11-20", toLocalDate: "2026-12-03" },
    );
    expect(state.fromLocalDate).toBe("2026-11-20");
    expect(state.toLocalDate).toBe("2026-12-03");

    const href = buildTimelineHref({ ...state, page: 2 });
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(params.get("fromLocalDate")).toBe("2026-11-20");
    expect(params.get("toLocalDate")).toBe("2026-12-03");
    expect(params.get("page")).toBe("2");
  });

  it("truncationLines：固定类型顺序、含窗口精确总数，窗口为 null 时省掉括号区间", () => {
    const lines = truncationLines({
      // 故意把 CAPTURE 放前面：输出必须按 TIMELINE_TYPES 的固定顺序重排
      truncatedTypes: ["CAPTURE", "TASK"],
      truncatedWindowCounts: { TASK: 260, CAPTURE: 208 },
      windowFromLocalDate: "2026-10-18",
      windowToLocalDate: "2026-10-31",
    });

    expect(lines.map((line) => line.type)).toEqual(["TASK", "CAPTURE"]);
    expect(lines[0]?.text).toBe("任务：仅显示最近 200 条，共 260 条（2026-10-18 ~ 2026-10-31）");
    expect(lines[1]?.text).toContain("共 208 条");

    // 越界页窗口是 null：不许拼一个假区间出来
    const noWindow = truncationLines({
      truncatedTypes: ["TASK"],
      truncatedWindowCounts: { TASK: 201 },
      windowFromLocalDate: null,
      windowToLocalDate: null,
    });
    expect(noWindow[0]?.text).toBe("任务：仅显示最近 200 条，共 201 条");
    expect(noWindow[0]?.text).not.toContain("~");

    // 数量缺失时只写上限，不编数字
    const noCount = truncationLines({
      truncatedTypes: ["STUDY"],
      truncatedWindowCounts: {},
      windowFromLocalDate: "2026-10-01",
      windowToLocalDate: "2026-10-03",
    });
    expect(noCount[0]?.text).toBe("学习：仅显示最近 200 条（2026-10-01 ~ 2026-10-03）");

    // 没有截断 → 空数组（组件据此返回 null，页面里不出现这个节点）
    expect(
      truncationLines({
        truncatedTypes: [],
        truncatedWindowCounts: {},
        windowFromLocalDate: "2026-10-01",
        windowToLocalDate: "2026-10-03",
      }),
    ).toEqual([]);
  });
});
