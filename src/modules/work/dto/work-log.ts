import type { WorkLog } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import type { WorkLogCategory } from "@/modules/work/enums";

/** WorkLog DTO：原文 content 原样保留；发生日期按 owner 时区派生。 */
export type WorkLogDto = {
  id: string;
  projectId: string | null;
  content: string;
  category: WorkLogCategory;
  occurredAt: string;
  occurredLocalDate: string;
  outcome: string | null;
  blocker: string | null;
  nextAction: string | null;
  durationMinutes: number | null;
  /** 来源 Capture 只读；原文在其 rawText 里，编辑日志不会覆盖。 */
  sourceCaptureId: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toWorkLogDto(log: WorkLog, timeZone: string): WorkLogDto {
  return {
    id: log.id,
    projectId: log.projectId,
    content: log.content,
    category: log.category as WorkLogCategory,
    occurredAt: log.occurredAt.toISOString(),
    occurredLocalDate: toLocalDate(log.occurredAt, timeZone),
    outcome: log.outcome,
    blocker: log.blocker,
    nextAction: log.nextAction,
    durationMinutes: log.durationMinutes,
    sourceCaptureId: log.sourceCaptureId,
    createdAt: log.createdAt.toISOString(),
    updatedAt: log.updatedAt.toISOString(),
  };
}
