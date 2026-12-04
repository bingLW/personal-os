import { truncationLines, type TruncationSource } from "./rules";

export type TimelineTruncationNoticeProps = {
  meta: TruncationSource;
};

/**
 * 截断提示（T30）：**一块**提示，被截断的类型**每类一行**。
 *
 * 几个必须说清的点：
 * - `role="status"` 而不是 `role="alert"`：截断不是错误，是"数据比一屏多"的正常结果，
 *   读屏应当温和播报而不是打断；
 * - 行序由 `truncationLines` 按固定的 `TIMELINE_TYPES` 排，不跟随服务端返回顺序；
 * - 数量是**当前页窗口内**的精确总数（`truncatedWindowCounts`），不是整个筛选区间——
 *   查 30 天而每页 14 天时，这里说的是最近 14 天的总数；
 * - 越界页的窗口是 `null`，此时括号里的区间整段省掉（见 `truncationLines`）；
 * - 没有被截断的类型就不渲染这一块（返回 `null`），常态下页面里没有这个节点。
 */
export function TimelineTruncationNotice({ meta }: TimelineTruncationNoticeProps) {
  const lines = truncationLines(meta);
  if (lines.length === 0) {
    return null;
  }

  return (
    <div
      role="status"
      className="border-warning/40 bg-warning-soft text-warning rounded-lg border px-3 py-2 text-sm"
    >
      <p className="font-medium">当前页有条目超出上限，只显示了一部分</p>
      <ul className="mt-1 space-y-0.5">
        {lines.map((line) => (
          <li key={line.type} className="break-words">
            {line.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
