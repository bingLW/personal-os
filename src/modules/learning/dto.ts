import { toLocalDate } from "@/lib/dates";
import { LEARNING_GOAL_STATUSES, type LearningGoalStatus } from "./schemas";

/**
 * 学习领域 DTO（phase2-design.md §2.2 / §3.2）。
 *
 * 白名单化：只输出显式字段，绝不直接返回 Prisma 行。
 * 日期按 owner 时区回算 `startLocalDate` / `targetLocalDate` / `occurredLocalDate`。
 */

// ---------------------------------------------------------------------------
// 源数据形状（结构化类型，Prisma 行可直接传入）
// ---------------------------------------------------------------------------

export type LearningGoalSource = {
  id: string;
  title: string;
  subject: string;
  description: string | null;
  status: string;
  startAt: Date | null;
  targetAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { studySessions: number };
};

export type StudySessionSource = {
  id: string;
  goalId: string | null;
  occurredAt: Date;
  durationMinutes: number;
  content: string;
  resource: string | null;
  completionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  goal: { title: string } | null;
};

export type LearningGoalStats = {
  studyCount: number;
  totalMinutes: number;
};

// ---------------------------------------------------------------------------
// DTO 类型
// ---------------------------------------------------------------------------

export type LearningGoalDto = {
  id: string;
  title: string;
  subject: string;
  description: string | null;
  status: LearningGoalStatus;
  startAt: string | null;
  startLocalDate: string | null;
  targetAt: string | null;
  targetLocalDate: string | null;
  /** 该目标下的学习记录条数（`_count`）。 */
  studyCount: number;
  /** 该目标下所有学习记录时长之和（`aggregate`）。 */
  totalMinutes: number;
  createdAt: string;
  updatedAt: string;
};

export type StudySessionDto = {
  id: string;
  goalId: string | null;
  goalTitle: string | null;
  occurredAt: string;
  occurredLocalDate: string;
  durationMinutes: number;
  content: string;
  resource: string | null;
  completionNote: string | null;
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// 映射函数
// ---------------------------------------------------------------------------

function toStatus(value: string): LearningGoalStatus {
  return (LEARNING_GOAL_STATUSES as readonly string[]).includes(value)
    ? (value as LearningGoalStatus)
    : "NOT_STARTED";
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function localDate(value: Date | null, timeZone: string): string | null {
  return value === null ? null : toLocalDate(value, timeZone);
}

export function toLearningGoalDto(
  source: LearningGoalSource,
  timeZone: string,
  totalMinutes: number,
): LearningGoalDto {
  return {
    id: source.id,
    title: source.title,
    subject: source.subject,
    description: source.description,
    status: toStatus(source.status),
    startAt: iso(source.startAt),
    startLocalDate: localDate(source.startAt, timeZone),
    targetAt: iso(source.targetAt),
    targetLocalDate: localDate(source.targetAt, timeZone),
    studyCount: source._count.studySessions,
    totalMinutes,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function toStudySessionDto(source: StudySessionSource, timeZone: string): StudySessionDto {
  return {
    id: source.id,
    goalId: source.goalId,
    goalTitle: source.goal?.title ?? null,
    occurredAt: source.occurredAt.toISOString(),
    occurredLocalDate: toLocalDate(source.occurredAt, timeZone),
    durationMinutes: source.durationMinutes,
    content: source.content,
    resource: source.resource,
    completionNote: source.completionNote,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}
