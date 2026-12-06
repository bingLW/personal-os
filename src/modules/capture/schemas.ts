import { z } from "zod";
import { paginationFields } from "@/lib/pagination";
import { CAPTURE_DOMAINS } from "@/modules/work/enums";
import { isoDateTimeSchema } from "@/modules/work/schemas/common";

/**
 * QuickCapture 请求 schema（phase1-design.md §3.6 / T20）。
 *
 * 状态与来源常量定义在本模块，不改写 work/enums。
 * `rawText` **不 trim**：原文必须逐字保存，任何规整都算改写原文。
 * `clientCaptureId` 由客户端 `crypto.randomUUID()` 生成，服务端只校验不生成。
 */
export const CAPTURE_STATUSES = ["DRAFT", "PENDING_TRIAGE", "CONFIRMED", "ARCHIVED"] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

export const CAPTURE_STATUS_LABELS: Record<CaptureStatus, string> = {
  DRAFT: "草稿",
  PENDING_TRIAGE: "待整理",
  CONFIRMED: "已确认",
  ARCHIVED: "已归档",
};

export const CAPTURE_SOURCES = ["WEB", "PWA_OFFLINE", "IMPORT", "AI_CONVERTED"] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/**
 * 客户端可声明的来源：只有普通网页与离线队列两种。
 * IMPORT / AI_CONVERTED 由服务端导入或后续 AI 流程写入，不接受客户端直接指定。
 */
export const CREATE_CAPTURE_SOURCES = ["WEB", "PWA_OFFLINE"] as const;
export type CreateCaptureSource = (typeof CREATE_CAPTURE_SOURCES)[number];

/**
 * 可被转换的状态：草稿与待整理。
 *
 * 服务层用它做抢占式条件更新，收件箱用它决定是否显示「转换」入口，
 * 两边共用同一份常量，避免"UI 显示按钮但接口 409"这种错位。
 */
export const CONVERTIBLE_CAPTURE_STATUSES: readonly CaptureStatus[] = ["DRAFT", "PENDING_TRIAGE"];

export const createCaptureSchema = z
  .object({
    clientCaptureId: z.uuid("clientCaptureId 必须是客户端生成的 UUID"),
    rawText: z.string().min(1, "原文不能为空").max(5000, "原文最多 5000 字"),
    domain: z.enum(CAPTURE_DOMAINS),
    occurredAt: isoDateTimeSchema.optional(),
    projectId: z.string().min(1).optional(),
    entryType: z.string().trim().min(1).max(80).optional(),
    source: z.enum(CREATE_CAPTURE_SOURCES).optional(),
  })
  .strict();

export type CreateCaptureInput = z.infer<typeof createCaptureSchema>;

export const updateCaptureSchema = z
  .object({
    rawText: z.string().min(1, "原文不能为空").max(5000, "原文最多 5000 字").optional(),
    domain: z.enum(CAPTURE_DOMAINS).optional(),
    entryType: z.string().trim().min(1).max(80).optional(),
    projectId: z.string().min(1).optional(),
    status: z.enum(CAPTURE_STATUSES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "没有需要更新的字段");

export type UpdateCaptureInput = z.infer<typeof updateCaptureSchema>;

export const listCapturesQuerySchema = z
  .object({
    domain: z.enum(CAPTURE_DOMAINS).optional(),
    status: z.enum(CAPTURE_STATUSES).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    ...paginationFields,
  })
  .strict();

export type ListCapturesQuery = z.infer<typeof listCapturesQuerySchema>;

export const captureIdParamSchema = z
  .object({ id: z.string().min(1, "id 不能为空") })
  .strict();

/** 转换目标（phase1-design.md §3.6 / 冲突 C7：Phase 1 只有手工 `/convert`）。 */
export const CONVERSION_TARGETS = ["WORKLOG", "TASK", "RAID"] as const;
export type ConversionTarget = (typeof CONVERSION_TARGETS)[number];

export const CONVERSION_TARGET_LABELS: Record<ConversionTarget, string> = {
  WORKLOG: "工作日志",
  TASK: "任务",
  RAID: "RAID 条目",
};

/** 审计 / ActivityEvent 里用的实体类型名，与各领域服务保持一致。 */
export const CONVERSION_TARGET_ENTITY_TYPES: Record<ConversionTarget, string> = {
  WORKLOG: "WorkLog",
  TASK: "Task",
  RAID: "RaidItem",
};

/**
 * `POST /api/captures/{id}/convert` 的请求体。
 *
 * `payload` 只检查"是普通对象"，字段细节交给三个领域的 create schema
 * （`createWorkLogSchema` / `createTaskSchema` / `createRaidSchema`），
 * 这样校验事实源仍然只有一处。
 *
 * `idempotencyKey` 只做 UUID 格式校验、**不落库**（Table 无此列，见冲突 C5）：
 * 真正防重复转换的是 `QuickCapture.status` 的条件更新（见 `conversion-service`）。
 */
export const convertCaptureSchema = z
  .object({
    target: z.enum(CONVERSION_TARGETS),
    idempotencyKey: z.uuid("idempotencyKey 必须是客户端生成的 UUID"),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ConvertCaptureRequest = z.infer<typeof convertCaptureSchema>;
