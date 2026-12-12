import { z } from "zod";
import { localDateRangeIsOrdered, localDateSchema } from "@/lib/schemas/common";
import {
  DIARY_ANALYSIS_TYPES,
  DIARY_EXPORT_FORMATS,
  DIARY_SYNC_MODES,
} from "./enums";

/**
 * 日记 API 的 Zod 校验。输入一律 `.strict()`，未知字段直接拒绝。
 */

const cursorSchema = z.string().min(1).max(64);

const periodShape = {
  analysisType: z.enum(DIARY_ANALYSIS_TYPES),
  periodStart: localDateSchema,
  periodEnd: localDateSchema,
  includePersonalOSContext: z.boolean().default(true),
  includeBodyMetrics: z.boolean().default(false),
  includeReviewText: z.boolean().default(false),
  question: z.string().trim().max(500).nullable().optional().default(null),
};

function validatePeriod(
  value: {
    analysisType: (typeof DIARY_ANALYSIS_TYPES)[number];
    periodStart: string;
    periodEnd: string;
    question: string | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (!localDateRangeIsOrdered({ fromLocalDate: value.periodStart, toLocalDate: value.periodEnd })) {
    ctx.addIssue({
      code: "custom",
      path: ["periodEnd"],
      message: "结束日期不能早于开始日期",
    });
    return;
  }
  if (value.analysisType === "DAILY" && value.periodStart !== value.periodEnd) {
    ctx.addIssue({
      code: "custom",
      path: ["periodEnd"],
      message: "日分析的开始日期与结束日期必须相同",
    });
  }
  if (value.analysisType === "QUESTION" && (value.question ?? "").trim() === "") {
    ctx.addIssue({
      code: "custom",
      path: ["question"],
      message: "定向问答必须填写问题",
    });
  }
}

export const diaryAnalysisPreviewInputSchema = z
  .object(periodShape)
  .strict()
  .superRefine(validatePeriod);
export type DiaryAnalysisPreviewInput = z.infer<typeof diaryAnalysisPreviewInputSchema>;

const contextHashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "contextHash 不合法，请重新预览");

export const diaryAnalysisGenerateInputSchema = z
  .object({
    ...periodShape,
    contextHash: contextHashSchema,
    confirm: z.literal(true),
  })
  .strict()
  .superRefine(validatePeriod);
export type DiaryAnalysisGenerateInput = z.infer<typeof diaryAnalysisGenerateInputSchema>;

export const diarySyncInputSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("incremental") }).strict(),
  z.object({ mode: z.literal("full"), confirmFullSync: z.literal(true) }).strict(),
]);
export type DiarySyncInput = z.infer<typeof diarySyncInputSchema>;

export const diaryClearMirrorInputSchema = z
  .object({ confirm: z.literal(true) })
  .strict();
export type DiaryClearMirrorInput = z.infer<typeof diaryClearMirrorInputSchema>;

export const diaryEntriesQuerySchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    tag: z.string().trim().max(50).optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: cursorSchema.optional(),
  })
  .strict()
  .refine((value) => localDateRangeIsOrdered({ fromLocalDate: value.from, toLocalDate: value.to }), {
    path: ["to"],
    message: "结束日期不能早于开始日期",
  });
export type DiaryEntriesQuery = z.infer<typeof diaryEntriesQuerySchema>;

export const diaryAnalyticsQuerySchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    groupBy: z.enum(["day", "week", "month"]).default("day"),
  })
  .strict()
  .refine((value) => localDateRangeIsOrdered({ fromLocalDate: value.from, toLocalDate: value.to }), {
    path: ["to"],
    message: "结束日期不能早于开始日期",
  });
export type DiaryAnalyticsQuery = z.infer<typeof diaryAnalyticsQuerySchema>;

export const diaryAnalysisListQuerySchema = z
  .object({
    analysisType: z.enum(DIARY_ANALYSIS_TYPES).optional(),
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: cursorSchema.optional(),
  })
  .strict()
  .refine((value) => localDateRangeIsOrdered({ fromLocalDate: value.from, toLocalDate: value.to }), {
    path: ["to"],
    message: "结束日期不能早于开始日期",
  });
export type DiaryAnalysisListQuery = z.infer<typeof diaryAnalysisListQuerySchema>;

export const diaryExportQuerySchema = z
  .object({ format: z.enum(DIARY_EXPORT_FORMATS) })
  .strict();
export type DiaryExportQuery = z.infer<typeof diaryExportQuerySchema>;

export const DIARY_JOBS = [
  "sync",
  "daily-analysis",
  "weekly-analysis",
  "monthly-analysis",
] as const;
export type DiaryJob = (typeof DIARY_JOBS)[number];

export const diaryJobInputSchema = z.object({ job: z.enum(DIARY_JOBS) }).strict();
export type DiaryJobInput = z.infer<typeof diaryJobInputSchema>;

/** 游标编码：`offset:20` 的 base64url；对外保持不透明。 */
export function encodeDiaryCursor(offset: number): string {
  return Buffer.from(`offset:${offset}`, "utf8").toString("base64url");
}

export function decodeDiaryCursor(cursor: string | undefined): number {
  if (cursor === undefined) {
    return 0;
  }
  try {
    const text = Buffer.from(cursor, "base64url").toString("utf8");
    const match = /^offset:(\d{1,7})$/.exec(text);
    if (match === null) {
      return 0;
    }
    return Number(match[1]);
  } catch {
    return 0;
  }
}

export { DIARY_SYNC_MODES };
