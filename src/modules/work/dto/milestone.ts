import type { Milestone } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import type { MilestoneStatus } from "@/modules/work/enums";

/** Milestone DTO（phase1-design.md §5）：三个日期各自独立，派生本地日期由服务端算。 */
function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function localDate(value: Date | null, timeZone: string): string | null {
  return value === null ? null : toLocalDate(value, timeZone);
}

export type MilestoneDto = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  plannedAt: string | null;
  forecastAt: string | null;
  completedAt: string | null;
  plannedLocalDate: string | null;
  forecastLocalDate: string | null;
  completedLocalDate: string | null;
  status: MilestoneStatus;
  acceptanceCriteria: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toMilestoneDto(milestone: Milestone, timeZone: string): MilestoneDto {
  return {
    id: milestone.id,
    projectId: milestone.projectId,
    name: milestone.name,
    description: milestone.description,
    plannedAt: iso(milestone.plannedAt),
    forecastAt: iso(milestone.forecastAt),
    completedAt: iso(milestone.completedAt),
    plannedLocalDate: localDate(milestone.plannedAt, timeZone),
    forecastLocalDate: localDate(milestone.forecastAt, timeZone),
    completedLocalDate: localDate(milestone.completedAt, timeZone),
    status: milestone.status as MilestoneStatus,
    acceptanceCriteria: milestone.acceptanceCriteria,
    createdAt: milestone.createdAt.toISOString(),
    updatedAt: milestone.updatedAt.toISOString(),
  };
}
