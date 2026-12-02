import type { StatusTone } from "@/components/ui/StatusBadge";
import { PROJECT_STATUS_LABELS, type ProjectStatus } from "@/modules/work/enums";

/** 项目状态 → 徽章配色 + 文字。颜色永远与文字同时使用。 */
export function projectStatusTone(status: string): StatusTone {
  switch (status) {
    case "ON_TRACK":
    case "DONE":
      return "success";
    case "AT_RISK":
    case "BLOCKED":
      return "danger";
    case "ON_HOLD":
      return "warning";
    case "ARCHIVED":
      return "neutral";
    default:
      return "info";
  }
}

/** 未知状态原样展示，不假装成已知状态。 */
export function projectStatusLabel(status: string): string {
  return PROJECT_STATUS_LABELS[status as ProjectStatus] ?? status;
}
