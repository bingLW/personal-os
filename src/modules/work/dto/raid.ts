import type { RaidItem } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import type { Likelihood, RaidStatus, RaidType, Severity } from "@/modules/work/enums";
import { computeRiskScore, type RiskScore } from "@/modules/work/rules/raid-score";

/** RAID DTO（phase1-design.md §5）：RISK 的评分含 basis，非 RISK 一律 null。 */
function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

export type RaidItemDto = {
  id: string;
  projectId: string | null;
  type: RaidType;
  title: string;
  description: string | null;
  severity: Severity | null;
  likelihood: Likelihood | null;
  riskScoreOverride: number | null;
  risk: RiskScore | null;
  ownerLabel: string | null;
  status: RaidStatus;
  identifiedAt: string;
  identifiedLocalDate: string;
  targetResolutionAt: string | null;
  targetResolutionLocalDate: string | null;
  mitigation: string | null;
  closureNote: string | null;
  closedAt: string | null;
  relatedTaskId: string | null;
  relatedMilestoneId: string | null;
  sourceCaptureId: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toRaidItemDto(item: RaidItem, timeZone: string): RaidItemDto {
  return {
    id: item.id,
    projectId: item.projectId,
    type: item.type as RaidType,
    title: item.title,
    description: item.description,
    severity: item.severity as Severity | null,
    likelihood: item.likelihood as Likelihood | null,
    riskScoreOverride: item.riskScoreOverride,
    risk: computeRiskScore({
      type: item.type as RaidType,
      severity: item.severity as Severity | null,
      likelihood: item.likelihood as Likelihood | null,
      riskScoreOverride: item.riskScoreOverride,
    }),
    ownerLabel: item.ownerLabel,
    status: item.status as RaidStatus,
    identifiedAt: item.identifiedAt.toISOString(),
    identifiedLocalDate: toLocalDate(item.identifiedAt, timeZone),
    targetResolutionAt: iso(item.targetResolutionAt),
    targetResolutionLocalDate:
      item.targetResolutionAt === null
        ? null
        : toLocalDate(item.targetResolutionAt, timeZone),
    mitigation: item.mitigation,
    closureNote: item.closureNote,
    closedAt: iso(item.closedAt),
    relatedTaskId: item.relatedTaskId,
    relatedMilestoneId: item.relatedMilestoneId,
    sourceCaptureId: item.sourceCaptureId,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}
