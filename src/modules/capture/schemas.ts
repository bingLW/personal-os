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

export const createCaptureSchema = z
  .object({
    clientCaptureId: z.uuid("clientCaptureId 必须是客户端生成的 UUID"),
    rawText: z.string().min(1, "原文不能为空").max(5000, "原文最多 5000 字"),
    domain: z.enum(CAPTURE_DOMAINS),
    occurredAt: isoDateTimeSchema.optional(),
    projectId: z.string().min(1).optional(),
    entryType: z.string().trim().min(1).max(80).optional(),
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
