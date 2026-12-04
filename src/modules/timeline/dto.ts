import { toLocalDate } from "@/lib/dates";
import { WORKOUT_TYPE_LABELS } from "@/modules/fitness/schemas";
import type { TimelineType } from "./schemas";
import { CAPTURE_DOMAIN_LABELS, TASK_STATUS_LABELS } from "@/modules/work/enums";

/**
 * 时间线 DTO（phase2-design.md §3.3 / T29）。
 *
 * 六类源表结构差异很大，统一压成 `TimelineItemDto`：
 * - `occurredAt` 是**生效时间**（UTC ISO 串），只有 TASK 是派生的：`dueAt ?? createdAt`；
 * - `localDate` 是生效时间在 owner 时区下的日期，分组键由服务端给，前端不再算时区；
 * - `title` / `subtitle` 由各领域自己决定取哪个字段，避免把"内容摘要 + 时长"这类
 *   拼装逻辑散落到服务层。
 */

/** 摘要长度上限（施工图 §3.3：内容摘要 60 字）。 */
export const TIMELINE_SUMMARY_LENGTH = 60;

export type TimelineItemDto = {
  type: TimelineType;
  id: string;
  /** owner 时区下的日期分组键（`YYYY-MM-DD`）。 */
  localDate: string;
  /** 生效时间（UTC ISO 8601）；TASK 为 `dueAt ?? createdAt`。 */
  occurredAt: string;
  title: string;
  subtitle: string | null;
};

export type TimelineDayDto = {
  localDate: string;
  items: TimelineItemDto[];
};

// ---------------------------------------------------------------------------
// 源数据形状（结构化类型，Prisma `select` 结果可直接传入）
// ---------------------------------------------------------------------------

export type TaskTimelineSource = {
  id: string;
  title: string;
  status: string;
  dueAt: Date | null;
  createdAt: Date;
};

export type MilestoneTimelineSource = {
  id: string;
  name: string;
  plannedAt: Date;
  project: { name: string };
};

export type WorkLogTimelineSource = {
  id: string;
  content: string;
  occurredAt: Date;
  project: { name: string } | null;
};

export type WorkoutTimelineSource = {
  id: string;
  workoutType: string;
  occurredAt: Date;
  durationMinutes: number | null;
  _count: { sets: number };
};

export type StudyTimelineSource = {
  id: string;
  content: string;
  occurredAt: Date;
  durationMinutes: number;
  goal: { title: string } | null;
};

export type CaptureTimelineSource = {
  id: string;
  rawText: string;
  domain: string;
  occurredAt: Date;
};

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

/** 取枚举中文标签；遇到未知值就原样返回，绝不抛错（历史数据可能带旧值）。 */
function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value;
}

/**
 * 摘要：多行文本压成单行（换行/连续空白折成一个空格），超长截断并加省略号。
 *
 * 时间线是"一眼扫过去"的列表，保留换行会让同一屏高度参差不齐。
 */
export function summarise(text: string, maxLength: number = TIMELINE_SUMMARY_LENGTH): string {
  const normalised = text.replace(/\s+/g, " ").trim();
  if (normalised.length <= maxLength) {
    return normalised;
  }
  return `${normalised.slice(0, maxLength)}…`;
}

/** 副标题由若干片段拼成，空片段自动丢弃；全空则返回 `null`。 */
export function joinSubtitle(parts: readonly (string | null | undefined)[]): string | null {
  const kept = parts.filter((part): part is string => typeof part === "string" && part !== "");
  return kept.length === 0 ? null : kept.join(" · ");
}

function buildItem(
  type: TimelineType,
  id: string,
  occurredAt: Date,
  timeZone: string,
  title: string,
  subtitle: string | null,
): TimelineItemDto {
  return {
    type,
    id,
    localDate: toLocalDate(occurredAt, timeZone),
    occurredAt: occurredAt.toISOString(),
    title,
    subtitle,
  };
}

// ---------------------------------------------------------------------------
// 各类型映射
// ---------------------------------------------------------------------------

/**
 * 任务：**生效时间 = `dueAt ?? createdAt`**。
 *
 * 没有截止时间的任务不该从时间线上消失，也不该被塞进"创建当天"之外的地方；
 * 用创建时间兜底是 §3.3 的明确约定，也是本阶段唯一的派生时间字段。
 */
export function taskTimelineItem(source: TaskTimelineSource, timeZone: string): TimelineItemDto {
  const effectiveAt = source.dueAt ?? source.createdAt;
  return buildItem(
    "TASK",
    source.id,
    effectiveAt,
    timeZone,
    source.title,
    labelOf(TASK_STATUS_LABELS, source.status),
  );
}

/** 里程碑：时间取 `plannedAt`（基线计划日），`plannedAt` 为空的里程碑不进时间线。 */
export function milestoneTimelineItem(
  source: MilestoneTimelineSource,
  timeZone: string,
): TimelineItemDto {
  return buildItem("MILESTONE", source.id, source.plannedAt, timeZone, source.name, source.project.name);
}

export function workLogTimelineItem(
  source: WorkLogTimelineSource,
  timeZone: string,
): TimelineItemDto {
  return buildItem(
    "WORK_LOG",
    source.id,
    source.occurredAt,
    timeZone,
    summarise(source.content),
    source.project === null ? null : source.project.name,
  );
}

export function workoutTimelineItem(
  source: WorkoutTimelineSource,
  timeZone: string,
): TimelineItemDto {
  return buildItem(
    "WORKOUT",
    source.id,
    source.occurredAt,
    timeZone,
    labelOf(WORKOUT_TYPE_LABELS, source.workoutType),
    joinSubtitle([
      source.durationMinutes === null ? null : `${source.durationMinutes} 分钟`,
      `${source._count.sets} 组`,
    ]),
  );
}

export function studyTimelineItem(
  source: StudyTimelineSource,
  timeZone: string,
): TimelineItemDto {
  return buildItem(
    "STUDY",
    source.id,
    source.occurredAt,
    timeZone,
    summarise(source.content),
    joinSubtitle([source.goal?.title ?? null, `${source.durationMinutes} 分钟`]),
  );
}

export function captureTimelineItem(
  source: CaptureTimelineSource,
  timeZone: string,
): TimelineItemDto {
  return buildItem(
    "CAPTURE",
    source.id,
    source.occurredAt,
    timeZone,
    summarise(source.rawText),
    labelOf(CAPTURE_DOMAIN_LABELS, source.domain),
  );
}
