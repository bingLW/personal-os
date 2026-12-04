import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { TIMELINE_TYPE_LABELS, type TimelineType } from "@/modules/timeline/schemas";

/**
 * 时间线条目的类型徽章（T30）。
 *
 * 色调表**放在这里而不是 `modules/timeline/schemas.ts`**：`StatusTone` 是展示层概念，
 * 模块层（schema / service）不该知道"任务是什么颜色"。同一份数据将来换一套配色，
 * 只该动这一个文件。
 *
 * 颜色只做辅助，语义靠文字（`TIMELINE_TYPE_LABELS`）承担——与 Phase 1 徽章约定一致。
 */
const TIMELINE_TYPE_TONES: Record<TimelineType, StatusTone> = {
  TASK: "info",
  MILESTONE: "success",
  WORK_LOG: "neutral",
  WORKOUT: "warning",
  STUDY: "success",
  CAPTURE: "neutral",
};

export type TimelineTypeBadgeProps = {
  type: TimelineType;
};

/** 类型徽章：文字来自模块层的唯一标签表，颜色来自本文件的本地常量。 */
export function TimelineTypeBadge({ type }: TimelineTypeBadgeProps) {
  return <StatusBadge tone={TIMELINE_TYPE_TONES[type]}>{TIMELINE_TYPE_LABELS[type]}</StatusBadge>;
}
