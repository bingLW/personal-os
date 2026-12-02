import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { RAID_TYPE_LABELS, type RaidType } from "@/modules/work/enums";

const TONES: Record<RaidType, StatusTone> = {
  RISK: "danger",
  ASSUMPTION: "info",
  ISSUE: "warning",
  DEPENDENCY: "neutral",
};

/** RAID 类型徽章：颜色 + 中文文字双编码，非 RISK 也一眼可读。 */
export function RaidTypeBadge({ type }: { type: string }) {
  const typed = type as RaidType;
  return <StatusBadge tone={TONES[typed] ?? "neutral"}>{RAID_TYPE_LABELS[typed] ?? type}</StatusBadge>;
}
