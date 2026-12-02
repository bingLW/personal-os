import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/modules/work/enums";

const TONES: Record<TaskStatus, StatusTone> = {
  TODO: "neutral",
  IN_PROGRESS: "info",
  BLOCKED: "danger",
  DONE: "success",
  CANCELLED: "warning",
};

/** 任务状态徽章：颜色 + 中文文字双编码，色盲用户也能读。 */
export function TaskStatusBadge({ status }: { status: string }) {
  const typed = status as TaskStatus;
  const tone = TONES[typed] ?? "neutral";
  return <StatusBadge tone={tone}>{TASK_STATUS_LABELS[typed] ?? status}</StatusBadge>;
}
