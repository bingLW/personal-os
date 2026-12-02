import type { QuickCapture } from "@/generated/prisma/client";
import { toLocalDate } from "@/lib/dates";
import { CAPTURE_DOMAINS, type CaptureDomain } from "@/modules/work/enums";
import type { CaptureSource, CaptureStatus } from "./schemas";

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** 仓储显式 select 的形状：刻意不取 suggestionJson（冲突 C5）。 */
export type QuickCaptureRow = Omit<QuickCapture, "suggestionJson">;

/** QuickCapture DTO（白名单字段；不输出 suggestionJson，见冲突 C5）。 */
export type QuickCaptureDto = {
  id: string;
  clientCaptureId: string;
  rawText: string;
  domain: CaptureDomain;
  entryType: string | null;
  occurredAt: string;
  occurredLocalDate: string;
  status: CaptureStatus;
  source: CaptureSource;
  projectId: string | null;
  confirmedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ConvertedTargetRef = {
  type: "TASK" | "RAID" | "WORKLOG";
  id: string;
};

export type CaptureDetailDto = QuickCaptureDto & {
  /** T22 转换后写入的实体引用；本任务只读，不写 suggestionJson。 */
  convertedTargets: ConvertedTargetRef[];
};

/** 详情查询行：基础字段 + 三个只读的目标 id 列表。 */
export type CaptureDetailSource = QuickCaptureRow & {
  derivedTasks: readonly { id: string }[];
  derivedRaidItems: readonly { id: string }[];
  derivedWorkLogs: readonly { id: string }[];
};

export function toQuickCaptureDto(capture: QuickCaptureRow, timeZone: string): QuickCaptureDto {
  return {
    id: capture.id,
    clientCaptureId: capture.clientCaptureId,
    rawText: capture.rawText,
    domain: (CAPTURE_DOMAINS as readonly string[]).includes(capture.domain)
      ? (capture.domain as CaptureDomain)
      : "UNCLASSIFIED",
    entryType: capture.entryType,
    occurredAt: capture.occurredAt.toISOString(),
    occurredLocalDate: toLocalDate(capture.occurredAt, timeZone),
    status: capture.status as CaptureStatus,
    source: capture.source as CaptureSource,
    projectId: capture.projectId,
    confirmedAt: iso(capture.confirmedAt),
    archivedAt: iso(capture.archivedAt),
    createdAt: capture.createdAt.toISOString(),
    updatedAt: capture.updatedAt.toISOString(),
  };
}

export function toCaptureDetailDto(source: CaptureDetailSource, timeZone: string): CaptureDetailDto {
  return {
    ...toQuickCaptureDto(source, timeZone),
    convertedTargets: [
      ...source.derivedTasks.map((task) => ({ type: "TASK" as const, id: task.id })),
      ...source.derivedRaidItems.map((item) => ({ type: "RAID" as const, id: item.id })),
      ...source.derivedWorkLogs.map((log) => ({ type: "WORKLOG" as const, id: log.id })),
    ],
  };
}
