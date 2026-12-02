import type { Project } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";

/**
 * Project DTO（phase1-design.md §5）。
 *
 * 规则：
 * - 所有 `DateTime` 输出 ISO 8601 UTC 字符串（`.toISOString()`，以 `Z` 结尾）
 * - 派生 `xxxLocalDate` 由服务端按 owner 时区计算，前端不做时区换算
 * - 显式列举字段，禁止 `...model` 展开
 */

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function localDate(value: Date | null, timeZone: string): string | null {
  return value === null ? null : toLocalDate(value, timeZone);
}

export type ProjectDto = {
  id: string;
  code: string | null;
  name: string;
  clientName: string | null;
  description: string | null;
  phase: string;
  status: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  plannedStartLocalDate: string | null;
  plannedEndLocalDate: string | null;
  actualStartAt: string | null;
  actualEndAt: string | null;
  healthNote: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toProjectDto(project: Project, timeZone: string): ProjectDto {
  return {
    id: project.id,
    code: project.code,
    name: project.name,
    clientName: project.clientName,
    description: project.description,
    phase: project.phase,
    status: project.status,
    plannedStartAt: iso(project.plannedStartAt),
    plannedEndAt: iso(project.plannedEndAt),
    plannedStartLocalDate: localDate(project.plannedStartAt, timeZone),
    plannedEndLocalDate: localDate(project.plannedEndAt, timeZone),
    actualStartAt: iso(project.actualStartAt),
    actualEndAt: iso(project.actualEndAt),
    healthNote: project.healthNote,
    archivedAt: iso(project.archivedAt),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export type RecentTaskSummary = {
  id: string;
  title: string;
  status: string;
  dueAt: string | null;
  dueLocalDate: string | null;
};

export type RecentMilestoneSummary = {
  id: string;
  name: string;
  status: string;
  plannedAt: string | null;
  plannedLocalDate: string | null;
  forecastAt: string | null;
  completedAt: string | null;
};

export type RecentRaidSummary = {
  id: string;
  type: string;
  title: string;
  status: string;
  severity: string | null;
  riskScoreOverride: number | null;
};

export type RecentWorkLogSummary = {
  id: string;
  content: string;
  occurredAt: string;
  occurredLocalDate: string;
  category: string;
};

export type ProjectChildCounts = {
  tasks: number;
  milestones: number;
  raidItems: number;
  workLogs: number;
};

/** Repository 白名单 select 对应的原始行形状（不是完整 Prisma model）。 */
type RecentTaskSource = { id: string; title: string; status: string; dueAt: Date | null };
type RecentMilestoneSource = {
  id: string;
  name: string;
  status: string;
  plannedAt: Date | null;
  forecastAt: Date | null;
  completedAt: Date | null;
};
type RecentRaidSource = {
  id: string;
  type: string;
  title: string;
  status: string;
  severity: string | null;
  riskScoreOverride: number | null;
};
type RecentWorkLogSource = { id: string; content: string; occurredAt: Date; category: string };

export type ProjectDetailSource = {
  project: Project;
  counts: ProjectChildCounts;
  recentTasks: RecentTaskSource[];
  recentMilestones: RecentMilestoneSource[];
  recentRaidItems: RecentRaidSource[];
  recentWorkLogs: RecentWorkLogSource[];
};

export type ProjectDetailDto = ProjectDto & {
  counts: ProjectChildCounts;
  recentTasks: RecentTaskSummary[];
  recentMilestones: RecentMilestoneSummary[];
  recentRaidItems: RecentRaidSummary[];
  recentWorkLogs: RecentWorkLogSummary[];
};

/** 工作日志正文最多带 200 字，避免详情响应体膨胀；完整正文走 `/api/work-logs/{id}`（T18）。 */
const WORK_LOG_EXCERPT_LENGTH = 200;

export function toProjectDetailDto(source: ProjectDetailSource, timeZone: string): ProjectDetailDto {
  const base = toProjectDto(source.project, timeZone);

  return {
    ...base,
    counts: {
      tasks: source.counts.tasks,
      milestones: source.counts.milestones,
      raidItems: source.counts.raidItems,
      workLogs: source.counts.workLogs,
    },
    recentTasks: source.recentTasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      dueAt: iso(task.dueAt),
      dueLocalDate: localDate(task.dueAt, timeZone),
    })),
    recentMilestones: source.recentMilestones.map((milestone) => ({
      id: milestone.id,
      name: milestone.name,
      status: milestone.status,
      plannedAt: iso(milestone.plannedAt),
      plannedLocalDate: localDate(milestone.plannedAt, timeZone),
      forecastAt: iso(milestone.forecastAt),
      completedAt: iso(milestone.completedAt),
    })),
    recentRaidItems: source.recentRaidItems.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      status: item.status,
      severity: item.severity,
      riskScoreOverride: item.riskScoreOverride,
    })),
    recentWorkLogs: source.recentWorkLogs.map((log) => ({
      id: log.id,
      content: log.content.slice(0, WORK_LOG_EXCERPT_LENGTH),
      occurredAt: log.occurredAt.toISOString(),
      occurredLocalDate: toLocalDate(log.occurredAt, timeZone),
      category: log.category,
    })),
  };
}
