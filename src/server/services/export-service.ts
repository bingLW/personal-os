import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { APP_VERSION } from "@/lib/app-meta";
import { toLocalDate } from "@/lib/dates";
import {
  CAPTURE_STATUS_LABELS,
  type CaptureStatus,
} from "@/modules/capture/schemas";
import { toCsv, type CsvCell } from "@/modules/export/csv";
import { buildMarkdownDocument, type MarkdownTable } from "@/modules/export/markdown";
import {
  EXPORT_DATASET_LABELS,
  EXPORT_FORMAT_ID,
  EXPORT_VERSION,
  type ExportDataset,
} from "@/modules/export/schema";
import {
  BODY_METRIC_TYPE_LABELS,
  WORKOUT_TYPE_LABELS,
  type BodyMetricType,
  type WorkoutType,
} from "@/modules/fitness/schemas";
import {
  LEARNING_GOAL_STATUS_LABELS,
  type LearningGoalStatus,
} from "@/modules/learning/schemas";
import {
  CAPTURE_DOMAIN_LABELS,
  LIKELIHOOD_LABELS,
  MILESTONE_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
  RAID_STATUS_LABELS,
  RAID_TYPE_LABELS,
  SEVERITY_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  WORK_LOG_CATEGORY_LABELS,
  projectPhaseLabel,
  type CaptureDomain,
  type Likelihood,
  type MilestoneStatus,
  type ProjectStatus,
  type RaidStatus,
  type RaidType,
  type Severity,
  type TaskStatus,
  type WorkLogCategory,
} from "@/modules/work/enums";
import type { ServiceContext } from "./context";

/**
 * 导出服务（phase3-design.md §3）。
 *
 * 安全边界：JSON 导出**不含** passwordHash、Session、AuthThrottle、AuditEvent、
 * ActivityEvent 与 suggestionJson；这些字段在 select 阶段就不取，避免"先查后删"漏掉。
 */

export const CAPTURE_SOURCE_LABELS: Record<string, string> = {
  WEB: "网页",
  PWA_OFFLINE: "离线同步",
  IMPORT: "导入",
  AI_CONVERTED: "AI 转换",
};

function label(map: Record<string, string>, value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  return map[value] ?? value;
}

function iso(value: Date | null | undefined): string {
  return value === null || value === undefined ? "" : value.toISOString();
}

function localDate(value: Date | null | undefined, timeZone: string): string {
  return value === null || value === undefined ? "" : toLocalDate(value, timeZone);
}

/** 文件名时间戳固定为 owner 时区，避免同一时刻导出出现两个文件名。 */
export function exportFileStamp(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? "00";
  return `${pick("year")}${pick("month")}${pick("day")}-${pick("hour")}${pick("minute")}${pick("second")}`;
}

// ---------------------------------------------------------------------------
// JSON 全量
// ---------------------------------------------------------------------------

const OWNER_EXPORT_SELECT = {
  email: true,
  displayName: true,
  timezone: true,
  locale: true,
  weekStartsOn: true,
  dateFormat: true,
  theme: true,
} as const satisfies Prisma.OwnerAccountSelect;

const PROJECT_SELECT = {
  id: true,
  code: true,
  name: true,
  clientName: true,
  description: true,
  phase: true,
  status: true,
  plannedStartAt: true,
  plannedEndAt: true,
  actualStartAt: true,
  actualEndAt: true,
  healthNote: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ProjectSelect;

const CAPTURE_SELECT = {
  id: true,
  clientCaptureId: true,
  rawText: true,
  domain: true,
  entryType: true,
  occurredAt: true,
  status: true,
  projectId: true,
  source: true,
  confirmedAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.QuickCaptureSelect;

const TASK_SELECT = {
  id: true,
  projectId: true,
  parentTaskId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  assigneeLabel: true,
  plannedStartAt: true,
  dueAt: true,
  completedAt: true,
  estimateMinutes: true,
  actualMinutes: true,
  tagsJson: true,
  sourceCaptureId: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.TaskSelect;

const MILESTONE_SELECT = {
  id: true,
  projectId: true,
  name: true,
  description: true,
  plannedAt: true,
  forecastAt: true,
  completedAt: true,
  status: true,
  acceptanceCriteria: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.MilestoneSelect;

const RAID_SELECT = {
  id: true,
  projectId: true,
  type: true,
  title: true,
  description: true,
  severity: true,
  likelihood: true,
  riskScoreOverride: true,
  ownerLabel: true,
  status: true,
  identifiedAt: true,
  targetResolutionAt: true,
  mitigation: true,
  closureNote: true,
  closedAt: true,
  relatedTaskId: true,
  relatedMilestoneId: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.RaidItemSelect;

const WORK_LOG_SELECT = {
  id: true,
  projectId: true,
  occurredAt: true,
  category: true,
  content: true,
  outcome: true,
  blocker: true,
  nextAction: true,
  durationMinutes: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WorkLogSelect;

const EXERCISE_SELECT = {
  id: true,
  name: true,
  category: true,
  isCustom: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ExerciseSelect;

const WORKOUT_SELECT = {
  id: true,
  workoutType: true,
  occurredAt: true,
  durationMinutes: true,
  perceivedEffort: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WorkoutSessionSelect;

const EXERCISE_SET_SELECT = {
  id: true,
  sessionId: true,
  exerciseId: true,
  exerciseNameSnapshot: true,
  setOrder: true,
  weight: true,
  weightUnit: true,
  reps: true,
  durationSeconds: true,
  distance: true,
  distanceUnit: true,
  notes: true,
  createdAt: true,
} as const satisfies Prisma.ExerciseSetSelect;

const BODY_METRIC_SELECT = {
  id: true,
  metricType: true,
  value: true,
  unit: true,
  measuredAt: true,
  method: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.BodyMetricSelect;

const LEARNING_GOAL_SELECT = {
  id: true,
  title: true,
  subject: true,
  description: true,
  status: true,
  startAt: true,
  targetAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.LearningGoalSelect;

const STUDY_SESSION_SELECT = {
  id: true,
  goalId: true,
  occurredAt: true,
  durationMinutes: true,
  content: true,
  resource: true,
  completionNote: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.StudySessionSelect;

const DAILY_REVIEW_SELECT = {
  id: true,
  localDate: true,
  timezone: true,
  highlights: true,
  unfinished: true,
  reasons: true,
  personalNote: true,
  aiDraft: true,
  finalText: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.DailyReviewSelect;

const WEEKLY_REVIEW_SELECT = {
  id: true,
  weekStartLocalDate: true,
  timezone: true,
  factsJson: true,
  aiDraft: true,
  finalText: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.WeeklyReviewSelect;

export type JsonExportPayload = {
  format: typeof EXPORT_FORMAT_ID;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  appVersion: string;
  timezone: string;
  data: {
    owner: Prisma.OwnerAccountGetPayload<{ select: typeof OWNER_EXPORT_SELECT }> | null;
    projects: Prisma.ProjectGetPayload<{ select: typeof PROJECT_SELECT }>[];
    quickCaptures: Prisma.QuickCaptureGetPayload<{ select: typeof CAPTURE_SELECT }>[];
    tasks: Prisma.TaskGetPayload<{ select: typeof TASK_SELECT }>[];
    milestones: Prisma.MilestoneGetPayload<{ select: typeof MILESTONE_SELECT }>[];
    raidItems: Prisma.RaidItemGetPayload<{ select: typeof RAID_SELECT }>[];
    workLogs: Prisma.WorkLogGetPayload<{ select: typeof WORK_LOG_SELECT }>[];
    exercises: Prisma.ExerciseGetPayload<{ select: typeof EXERCISE_SELECT }>[];
    workoutSessions: Prisma.WorkoutSessionGetPayload<{ select: typeof WORKOUT_SELECT }>[];
    exerciseSets: Prisma.ExerciseSetGetPayload<{ select: typeof EXERCISE_SET_SELECT }>[];
    bodyMetrics: Prisma.BodyMetricGetPayload<{ select: typeof BODY_METRIC_SELECT }>[];
    learningGoals: Prisma.LearningGoalGetPayload<{ select: typeof LEARNING_GOAL_SELECT }>[];
    studySessions: Prisma.StudySessionGetPayload<{ select: typeof STUDY_SESSION_SELECT }>[];
    dailyReviews: Prisma.DailyReviewGetPayload<{ select: typeof DAILY_REVIEW_SELECT }>[];
    weeklyReviews: Prisma.WeeklyReviewGetPayload<{ select: typeof WEEKLY_REVIEW_SELECT }>[];
  };
};

export async function buildJsonExport(
  ownerId: string,
  ctx: ServiceContext,
): Promise<JsonExportPayload> {
  const [
    owner,
    projects,
    quickCaptures,
    tasks,
    milestones,
    raidItems,
    workLogs,
    exercises,
    workoutSessions,
    exerciseSets,
    bodyMetrics,
    learningGoals,
    studySessions,
    dailyReviews,
    weeklyReviews,
  ] = await Promise.all([
    ctx.prisma.ownerAccount.findUnique({ where: { id: ownerId }, select: OWNER_EXPORT_SELECT }),
    ctx.prisma.project.findMany({ select: PROJECT_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.quickCapture.findMany({ select: CAPTURE_SELECT, orderBy: { occurredAt: "asc" } }),
    ctx.prisma.task.findMany({ select: TASK_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.milestone.findMany({ select: MILESTONE_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.raidItem.findMany({ select: RAID_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.workLog.findMany({ select: WORK_LOG_SELECT, orderBy: { occurredAt: "asc" } }),
    ctx.prisma.exercise.findMany({ select: EXERCISE_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.workoutSession.findMany({ select: WORKOUT_SELECT, orderBy: { occurredAt: "asc" } }),
    ctx.prisma.exerciseSet.findMany({ select: EXERCISE_SET_SELECT, orderBy: { id: "asc" } }),
    ctx.prisma.bodyMetric.findMany({ select: BODY_METRIC_SELECT, orderBy: { measuredAt: "asc" } }),
    ctx.prisma.learningGoal.findMany({ select: LEARNING_GOAL_SELECT, orderBy: { createdAt: "asc" } }),
    ctx.prisma.studySession.findMany({ select: STUDY_SESSION_SELECT, orderBy: { occurredAt: "asc" } }),
    ctx.prisma.dailyReview.findMany({ select: DAILY_REVIEW_SELECT, orderBy: { localDate: "asc" } }),
    ctx.prisma.weeklyReview.findMany({
      select: WEEKLY_REVIEW_SELECT,
      orderBy: { weekStartLocalDate: "asc" },
    }),
  ]);

  return {
    format: EXPORT_FORMAT_ID,
    version: EXPORT_VERSION,
    exportedAt: ctx.now.toISOString(),
    appVersion: APP_VERSION,
    timezone: ctx.timeZone,
    data: {
      owner,
      projects,
      quickCaptures,
      tasks,
      milestones,
      raidItems,
      workLogs,
      exercises,
      workoutSessions,
      exerciseSets,
      bodyMetrics,
      learningGoals,
      studySessions,
      dailyReviews,
      weeklyReviews,
    },
  };
}

// ---------------------------------------------------------------------------
// CSV（单数据集）
// ---------------------------------------------------------------------------

export type CsvExport = { filename: string; content: string };

type CsvTable = { headers: string[]; rows: CsvCell[][] };

async function buildCsvTable(dataset: ExportDataset, ctx: ServiceContext): Promise<CsvTable> {
  switch (dataset) {
    case "projects": {
      const rows = await ctx.prisma.project.findMany({
        select: PROJECT_SELECT,
        orderBy: { createdAt: "asc" },
      });
      return {
        headers: [
          "ID",
          "编号",
          "名称",
          "客户",
          "阶段",
          "状态",
          "计划开始",
          "计划结束",
          "实际开始",
          "实际结束",
          "健康备注",
          "归档时间",
        ],
        rows: rows.map((row) => [
          row.id,
          row.code,
          row.name,
          row.clientName,
          projectPhaseLabel(row.phase),
          label(PROJECT_STATUS_LABELS, row.status),
          iso(row.plannedStartAt),
          iso(row.plannedEndAt),
          iso(row.actualStartAt),
          iso(row.actualEndAt),
          row.healthNote,
          iso(row.archivedAt),
        ]),
      };
    }
    case "tasks": {
      const rows = await ctx.prisma.task.findMany({
        select: {
          ...TASK_SELECT,
          project: { select: { name: true } },
          parentTask: { select: { title: true } },
        },
        orderBy: { createdAt: "asc" },
      });
      return {
        headers: [
          "ID",
          "标题",
          "项目",
          "父任务",
          "状态",
          "优先级",
          "负责人",
          "计划开始",
          "截止时间",
          "完成时间",
          "预估分钟",
          "实际分钟",
          "标签",
          "归档时间",
        ],
        rows: rows.map((row) => [
          row.id,
          row.title,
          row.project?.name,
          row.parentTask?.title,
          label(TASK_STATUS_LABELS, row.status),
          label(TASK_PRIORITY_LABELS, row.priority),
          row.assigneeLabel,
          iso(row.plannedStartAt),
          iso(row.dueAt),
          iso(row.completedAt),
          row.estimateMinutes,
          row.actualMinutes,
          row.tagsJson,
          iso(row.archivedAt),
        ]),
      };
    }
    case "milestones": {
      const rows = await ctx.prisma.milestone.findMany({
        select: { ...MILESTONE_SELECT, project: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      });
      return {
        headers: ["ID", "名称", "项目", "状态", "计划日期", "预测日期", "完成日期", "验收标准"],
        rows: rows.map((row) => [
          row.id,
          row.name,
          row.project.name,
          label(MILESTONE_STATUS_LABELS, row.status),
          iso(row.plannedAt),
          iso(row.forecastAt),
          iso(row.completedAt),
          row.acceptanceCriteria,
        ]),
      };
    }
    case "raid-items": {
      const rows = await ctx.prisma.raidItem.findMany({
        select: { ...RAID_SELECT, project: { select: { name: true } } },
        orderBy: { identifiedAt: "asc" },
      });
      return {
        headers: [
          "ID",
          "类型",
          "标题",
          "项目",
          "严重度",
          "可能性",
          "风险分",
          "负责人",
          "状态",
          "识别时间",
          "目标解决",
          "缓解措施",
          "关闭时间",
        ],
        rows: rows.map((row) => [
          row.id,
          label(RAID_TYPE_LABELS, row.type),
          row.title,
          row.project?.name,
          label(SEVERITY_LABELS, row.severity),
          label(LIKELIHOOD_LABELS, row.likelihood),
          row.riskScoreOverride,
          row.ownerLabel,
          label(RAID_STATUS_LABELS, row.status),
          iso(row.identifiedAt),
          iso(row.targetResolutionAt),
          row.mitigation,
          iso(row.closedAt),
        ]),
      };
    }
    case "work-logs": {
      const rows = await ctx.prisma.workLog.findMany({
        select: { ...WORK_LOG_SELECT, project: { select: { name: true } } },
        orderBy: { occurredAt: "asc" },
      });
      return {
        headers: ["ID", "日期", "项目", "分类", "内容", "结果", "阻塞", "下一步", "时长分钟"],
        rows: rows.map((row) => [
          row.id,
          localDate(row.occurredAt, ctx.timeZone),
          row.project?.name,
          label(WORK_LOG_CATEGORY_LABELS, row.category),
          row.content,
          row.outcome,
          row.blocker,
          row.nextAction,
          row.durationMinutes,
        ]),
      };
    }
    case "captures": {
      const rows = await ctx.prisma.quickCapture.findMany({
        select: CAPTURE_SELECT,
        orderBy: { occurredAt: "asc" },
      });
      return {
        headers: ["ID", "原文", "领域", "来源", "状态", "发生日期", "创建时间"],
        rows: rows.map((row) => [
          row.id,
          row.rawText,
          label(CAPTURE_DOMAIN_LABELS, row.domain),
          label(CAPTURE_SOURCE_LABELS, row.source),
          label(CAPTURE_STATUS_LABELS, row.status),
          localDate(row.occurredAt, ctx.timeZone),
          iso(row.createdAt),
        ]),
      };
    }
    case "workout-sessions": {
      const rows = await ctx.prisma.workoutSession.findMany({
        select: WORKOUT_SELECT,
        orderBy: { occurredAt: "asc" },
      });
      return {
        headers: ["ID", "类型", "日期", "时长分钟", "主观强度", "备注"],
        rows: rows.map((row) => [
          row.id,
          label(WORKOUT_TYPE_LABELS, row.workoutType),
          localDate(row.occurredAt, ctx.timeZone),
          row.durationMinutes,
          row.perceivedEffort,
          row.notes,
        ]),
      };
    }
    case "body-metrics": {
      const rows = await ctx.prisma.bodyMetric.findMany({
        select: BODY_METRIC_SELECT,
        orderBy: { measuredAt: "asc" },
      });
      return {
        headers: ["ID", "指标", "数值", "单位", "测量日期", "方法", "备注"],
        rows: rows.map((row) => [
          row.id,
          label(BODY_METRIC_TYPE_LABELS, row.metricType),
          row.value,
          row.unit,
          localDate(row.measuredAt, ctx.timeZone),
          row.method,
          row.notes,
        ]),
      };
    }
    case "learning-goals": {
      const rows = await ctx.prisma.learningGoal.findMany({
        select: LEARNING_GOAL_SELECT,
        orderBy: { createdAt: "asc" },
      });
      return {
        headers: ["ID", "标题", "主题", "状态", "开始日期", "目标日期", "描述"],
        rows: rows.map((row) => [
          row.id,
          row.title,
          row.subject,
          label(LEARNING_GOAL_STATUS_LABELS, row.status),
          iso(row.startAt),
          iso(row.targetAt),
          row.description,
        ]),
      };
    }
    case "study-sessions": {
      const rows = await ctx.prisma.studySession.findMany({
        select: { ...STUDY_SESSION_SELECT, goal: { select: { title: true } } },
        orderBy: { occurredAt: "asc" },
      });
      return {
        headers: ["ID", "日期", "学习目标", "时长分钟", "内容", "资源", "完成说明"],
        rows: rows.map((row) => [
          row.id,
          localDate(row.occurredAt, ctx.timeZone),
          row.goal?.title,
          row.durationMinutes,
          row.content,
          row.resource,
          row.completionNote,
        ]),
      };
    }
  }
}

export async function buildCsvExport(
  dataset: ExportDataset,
  ctx: ServiceContext,
): Promise<CsvExport> {
  const table = await buildCsvTable(dataset, ctx);
  return {
    filename: `personal-os-${dataset}-${exportFileStamp(ctx.now, ctx.timeZone)}.csv`,
    content: toCsv(table.headers, table.rows),
  };
}

// ---------------------------------------------------------------------------
// Markdown 摘要
// ---------------------------------------------------------------------------

function truncate(text: string | null, length = 80): string {
  if (text === null || text === "") {
    return "";
  }
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

export type MarkdownExport = { filename: string; content: string };

export async function buildMarkdownExport(ctx: ServiceContext): Promise<MarkdownExport> {
  const [
    counts,
    projects,
    tasks,
    raidItems,
    workLogs,
    workouts,
    studies,
    dailyReviews,
    weeklyReviews,
  ] = await Promise.all([
    ctx.prisma.$transaction([
      ctx.prisma.project.count(),
      ctx.prisma.quickCapture.count(),
      ctx.prisma.task.count(),
      ctx.prisma.milestone.count(),
      ctx.prisma.raidItem.count(),
      ctx.prisma.workLog.count(),
      ctx.prisma.workoutSession.count(),
      ctx.prisma.exercise.count(),
      ctx.prisma.exerciseSet.count(),
      ctx.prisma.bodyMetric.count(),
      ctx.prisma.learningGoal.count(),
      ctx.prisma.studySession.count(),
      ctx.prisma.dailyReview.count(),
      ctx.prisma.weeklyReview.count(),
    ]),
    ctx.prisma.project.findMany({
      select: { name: true, phase: true, status: true, plannedEndAt: true },
      orderBy: { createdAt: "asc" },
    }),
    ctx.prisma.task.findMany({
      select: {
        title: true,
        status: true,
        priority: true,
        dueAt: true,
        project: { select: { name: true } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      take: 100,
    }),
    ctx.prisma.raidItem.findMany({
      select: { type: true, title: true, severity: true, status: true },
      orderBy: { identifiedAt: "asc" },
      take: 100,
    }),
    ctx.prisma.workLog.findMany({
      select: { occurredAt: true, content: true, project: { select: { name: true } } },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    ctx.prisma.workoutSession.findMany({
      select: { workoutType: true, occurredAt: true, durationMinutes: true },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    ctx.prisma.studySession.findMany({
      select: { occurredAt: true, durationMinutes: true, content: true, goal: { select: { title: true } } },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    ctx.prisma.dailyReview.findMany({
      select: { localDate: true, finalText: true, highlights: true },
      orderBy: { localDate: "desc" },
      take: 30,
    }),
    ctx.prisma.weeklyReview.findMany({
      select: { weekStartLocalDate: true, finalText: true },
      orderBy: { weekStartLocalDate: "desc" },
      take: 12,
    }),
  ]);

  const countItems = [
    "项目",
    "快速记录",
    "任务",
    "里程碑",
    "RAID 条目",
    "工作日志",
    "训练记录",
    "动作",
    "训练组",
    "身体指标",
    "学习目标",
    "学习记录",
    "日复盘",
    "周复盘",
  ].map((labelText, index) => ({ label: labelText, count: counts[index] ?? 0 }));

  const tables: MarkdownTable[] = [
    {
      title: "项目",
      headers: ["名称", "阶段", "状态", "计划结束"],
      rows: projects.map((row) => [
        row.name,
        projectPhaseLabel(row.phase),
        label(PROJECT_STATUS_LABELS, row.status),
        localDate(row.plannedEndAt, ctx.timeZone),
      ]),
    },
    {
      title: "任务（最近 100 条）",
      headers: ["标题", "项目", "状态", "优先级", "截止"],
      rows: tasks.map((row) => [
        row.title,
        row.project?.name ?? "",
        label(TASK_STATUS_LABELS, row.status),
        label(TASK_PRIORITY_LABELS, row.priority),
        localDate(row.dueAt, ctx.timeZone),
      ]),
    },
    {
      title: "RAID（最近 100 条）",
      headers: ["类型", "标题", "严重度", "状态"],
      rows: raidItems.map((row) => [
        label(RAID_TYPE_LABELS, row.type),
        row.title,
        label(SEVERITY_LABELS, row.severity),
        label(RAID_STATUS_LABELS, row.status),
      ]),
    },
    {
      title: "工作日志（最近 50 条）",
      headers: ["日期", "项目", "内容"],
      rows: workLogs.map((row) => [
        localDate(row.occurredAt, ctx.timeZone),
        row.project?.name ?? "",
        truncate(row.content),
      ]),
    },
    {
      title: "训练（最近 50 条）",
      headers: ["日期", "类型", "时长（分钟）"],
      rows: workouts.map((row) => [
        localDate(row.occurredAt, ctx.timeZone),
        label(WORKOUT_TYPE_LABELS, row.workoutType),
        row.durationMinutes === null ? "" : String(row.durationMinutes),
      ]),
    },
    {
      title: "学习（最近 50 条）",
      headers: ["日期", "目标", "时长（分钟）", "内容"],
      rows: studies.map((row) => [
        localDate(row.occurredAt, ctx.timeZone),
        row.goal?.title ?? "",
        String(row.durationMinutes),
        truncate(row.content),
      ]),
    },
    {
      title: "日复盘（最近 30 条）",
      headers: ["日期", "最终文本 / 亮点"],
      rows: dailyReviews.map((row) => [
        row.localDate,
        truncate(row.finalText ?? row.highlights),
      ]),
    },
    {
      title: "周复盘（最近 12 条）",
      headers: ["周首日", "最终文本"],
      rows: weeklyReviews.map((row) => [row.weekStartLocalDate, truncate(row.finalText)]),
    },
  ];

  return {
    filename: `personal-os-summary-${exportFileStamp(ctx.now, ctx.timeZone)}.md`,
    content: buildMarkdownDocument({
      exportedAt: ctx.now.toISOString(),
      timeZone: ctx.timeZone,
      appVersion: APP_VERSION,
      counts: countItems,
      tables,
    }),
  };
}

export const exportDatasetLabels = EXPORT_DATASET_LABELS;

// 类型辅助：让数据集映射里写状态标签时不必重复断言。
export type ExportStatusLabel =
  | CaptureStatus
  | TaskStatus
  | ProjectStatus
  | MilestoneStatus
  | RaidType
  | RaidStatus
  | Severity
  | Likelihood
  | WorkLogCategory
  | CaptureDomain
  | WorkoutType
  | BodyMetricType
  | LearningGoalStatus;
