import { z } from "zod";
import { CAPTURE_SOURCES, CAPTURE_STATUSES } from "@/modules/capture/schemas";
import { EXPORT_FORMAT_ID, EXPORT_VERSION } from "@/modules/export/schema";
import { BODY_METRIC_TYPES, WORKOUT_TYPES } from "@/modules/fitness/schemas";
import { LEARNING_GOAL_STATUSES } from "@/modules/learning/schemas";
import {
  CAPTURE_DOMAINS,
  LIKELIHOODS,
  MILESTONE_STATUSES,
  PROJECT_STATUSES,
  RAID_STATUSES,
  RAID_TYPES,
  SEVERITIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  WORK_LOG_CATEGORIES,
} from "@/modules/work/enums";

/**
 * 导入校验 schema（phase3-design.md §4）。
 *
 * 以 `.strict()` 拒绝未知字段：宁可让用户看到明确的"不支持字段"，
 * 也不要静默丢数据。日期保留 ISO 字符串，写入时由服务层转 `Date`。
 */

const isoDate = z
  .string()
  .min(1, "时间不能为空")
  .refine((value) => !Number.isNaN(Date.parse(value)), "不是有效的时间");

const nullableIsoDate = isoDate.nullable();
const nullableText = z.string().nullable();
const nullableId = z.string().min(1).nullable();

const ownerSchema = z
  .object({
    email: z.string().min(1),
    displayName: nullableText,
    timezone: z.string().min(1),
    locale: z.string().min(1),
    weekStartsOn: z.number().int().min(0).max(6),
    dateFormat: z.string().min(1),
    theme: z.string().min(1),
  })
  .strict();

const projectSchema = z
  .object({
    id: z.string().min(1),
    code: nullableText,
    name: z.string().min(1).max(200),
    clientName: nullableText,
    description: nullableText,
    phase: z.string().min(1).max(80),
    status: z.enum(PROJECT_STATUSES),
    plannedStartAt: nullableIsoDate,
    plannedEndAt: nullableIsoDate,
    actualStartAt: nullableIsoDate,
    actualEndAt: nullableIsoDate,
    healthNote: nullableText,
    archivedAt: nullableIsoDate,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const captureSchema = z
  .object({
    id: z.string().min(1),
    clientCaptureId: z.uuid("clientCaptureId 必须是 UUID"),
    rawText: z.string().min(1).max(5000),
    domain: z.enum(CAPTURE_DOMAINS),
    entryType: nullableText,
    occurredAt: isoDate,
    status: z.enum(CAPTURE_STATUSES),
    projectId: nullableId,
    source: z.enum(CAPTURE_SOURCES),
    confirmedAt: nullableIsoDate,
    archivedAt: nullableIsoDate,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const taskSchema = z
  .object({
    id: z.string().min(1),
    projectId: nullableId,
    parentTaskId: nullableId,
    title: z.string().min(1).max(300),
    description: nullableText,
    status: z.enum(TASK_STATUSES),
    priority: z.enum(TASK_PRIORITIES),
    assigneeLabel: nullableText,
    plannedStartAt: nullableIsoDate,
    dueAt: nullableIsoDate,
    completedAt: nullableIsoDate,
    estimateMinutes: z.number().int().min(0).nullable(),
    actualMinutes: z.number().int().min(0).nullable(),
    tagsJson: nullableText,
    sourceCaptureId: nullableId,
    archivedAt: nullableIsoDate,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const milestoneSchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    name: z.string().min(1).max(200),
    description: nullableText,
    plannedAt: nullableIsoDate,
    forecastAt: nullableIsoDate,
    completedAt: nullableIsoDate,
    status: z.enum(MILESTONE_STATUSES),
    acceptanceCriteria: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const raidSchema = z
  .object({
    id: z.string().min(1),
    projectId: nullableId,
    type: z.enum(RAID_TYPES),
    title: z.string().min(1).max(300),
    description: nullableText,
    severity: z.enum(SEVERITIES).nullable(),
    likelihood: z.enum(LIKELIHOODS).nullable(),
    riskScoreOverride: z.number().int().min(1).max(25).nullable(),
    ownerLabel: nullableText,
    status: z.enum(RAID_STATUSES),
    identifiedAt: isoDate,
    targetResolutionAt: nullableIsoDate,
    mitigation: nullableText,
    closureNote: nullableText,
    closedAt: nullableIsoDate,
    relatedTaskId: nullableId,
    relatedMilestoneId: nullableId,
    sourceCaptureId: nullableId,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const workLogSchema = z
  .object({
    id: z.string().min(1),
    projectId: nullableId,
    occurredAt: isoDate,
    category: z.enum(WORK_LOG_CATEGORIES),
    content: z.string().min(1).max(5000),
    outcome: nullableText,
    blocker: nullableText,
    nextAction: nullableText,
    durationMinutes: z.number().int().min(0).nullable(),
    sourceCaptureId: nullableId,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const exerciseSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(120),
    category: nullableText,
    isCustom: z.boolean(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const workoutSessionSchema = z
  .object({
    id: z.string().min(1),
    workoutType: z.enum(WORKOUT_TYPES),
    occurredAt: isoDate,
    durationMinutes: z.number().int().min(0).nullable(),
    perceivedEffort: z.number().int().min(1).max(10).nullable(),
    notes: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const exerciseSetSchema = z
  .object({
    id: z.string().min(1),
    sessionId: z.string().min(1),
    exerciseId: nullableId,
    exerciseNameSnapshot: z.string().min(1).max(120),
    setOrder: z.number().int().min(1),
    weight: z.number().nullable(),
    weightUnit: z.string().nullable(),
    reps: z.number().int().min(0).nullable(),
    durationSeconds: z.number().int().min(0).nullable(),
    distance: z.number().nullable(),
    distanceUnit: z.string().nullable(),
    notes: nullableText,
    createdAt: isoDate,
  })
  .strict();

const bodyMetricSchema = z
  .object({
    id: z.string().min(1),
    metricType: z.enum(BODY_METRIC_TYPES),
    value: z.number(),
    unit: z.string().min(1).max(20),
    measuredAt: isoDate,
    method: nullableText,
    notes: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const learningGoalSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1).max(200),
    subject: z.string().min(1).max(120),
    description: nullableText,
    status: z.enum(LEARNING_GOAL_STATUSES),
    startAt: nullableIsoDate,
    targetAt: nullableIsoDate,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const studySessionSchema = z
  .object({
    id: z.string().min(1),
    goalId: nullableId,
    occurredAt: isoDate,
    durationMinutes: z.number().int().min(1),
    content: z.string().min(1).max(5000),
    resource: nullableText,
    completionNote: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const dailyReviewSchema = z
  .object({
    id: z.string().min(1),
    localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD"),
    timezone: z.string().min(1),
    highlights: nullableText,
    unfinished: nullableText,
    reasons: nullableText,
    personalNote: nullableText,
    aiDraft: nullableText,
    finalText: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

const weeklyReviewSchema = z
  .object({
    id: z.string().min(1),
    weekStartLocalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD"),
    timezone: z.string().min(1),
    factsJson: z.string().min(1),
    aiDraft: nullableText,
    finalText: nullableText,
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict();

export const importDataSchema = z
  .object({
    owner: ownerSchema.nullable(),
    projects: z.array(projectSchema),
    quickCaptures: z.array(captureSchema),
    tasks: z.array(taskSchema),
    milestones: z.array(milestoneSchema),
    raidItems: z.array(raidSchema),
    workLogs: z.array(workLogSchema),
    exercises: z.array(exerciseSchema),
    workoutSessions: z.array(workoutSessionSchema),
    exerciseSets: z.array(exerciseSetSchema),
    bodyMetrics: z.array(bodyMetricSchema),
    learningGoals: z.array(learningGoalSchema),
    studySessions: z.array(studySessionSchema),
    dailyReviews: z.array(dailyReviewSchema),
    weeklyReviews: z.array(weeklyReviewSchema),
  })
  .strict();

export const importPayloadSchema = z
  .object({
    format: z.literal(EXPORT_FORMAT_ID, { message: "不是 Personal OS 导出文件" }),
    version: z.literal(EXPORT_VERSION, { message: "不支持的导出格式版本" }),
    exportedAt: isoDate,
    appVersion: z.string().min(1),
    timezone: z.string().min(1),
    data: importDataSchema,
  })
  .strict();

/** 导入请求体上限（10 MB）；预览与应用共用。 */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

/** `POST /api/import`：必须显式确认。 */
export const importApplyBodySchema = z
  .object({
    payload: z.unknown(),
    confirm: z.literal(true, { message: "必须显式确认导入" }),
  })
  .strict();

export type ImportPayload = z.infer<typeof importPayloadSchema>;
export type ImportData = ImportPayload["data"];
export type ImportTableName = Exclude<keyof ImportData, "owner"> & string;

/** 业务表（owner 不导入）。顺序与写入顺序一致。 */
export const IMPORT_TABLE_ORDER = [
  "projects",
  "quickCaptures",
  "tasks",
  "milestones",
  "raidItems",
  "workLogs",
  "exercises",
  "workoutSessions",
  "exerciseSets",
  "bodyMetrics",
  "learningGoals",
  "studySessions",
  "dailyReviews",
  "weeklyReviews",
] as const satisfies readonly ImportTableName[];

export const IMPORT_TABLE_LABELS: Record<ImportTableName, string> = {
  projects: "项目",
  quickCaptures: "快速记录",
  tasks: "任务",
  milestones: "里程碑",
  raidItems: "RAID 条目",
  workLogs: "工作日志",
  exercises: "动作",
  workoutSessions: "训练记录",
  exerciseSets: "训练组",
  bodyMetrics: "身体指标",
  learningGoals: "学习目标",
  studySessions: "学习记录",
  dailyReviews: "日复盘",
  weeklyReviews: "周复盘",
};
