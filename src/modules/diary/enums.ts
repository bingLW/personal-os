/**
 * 日记模块的受控枚举与中文标签。
 *
 * SQLite 没有原生 enum，数据库存字符串，边界一律由 Zod 校验。
 */

export const DIARY_ANALYSIS_TYPES = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "CUSTOM",
  "QUESTION",
] as const;
export type DiaryAnalysisType = (typeof DIARY_ANALYSIS_TYPES)[number];

export const DIARY_ANALYSIS_TYPE_LABELS: Record<DiaryAnalysisType, string> = {
  DAILY: "日分析",
  WEEKLY: "周分析",
  MONTHLY: "月分析",
  CUSTOM: "自定义区间",
  QUESTION: "定向问答",
};

export const DIARY_ANALYSIS_STATUSES = ["GENERATED", "FAILED", "SUPERSEDED"] as const;
export type DiaryAnalysisStatus = (typeof DIARY_ANALYSIS_STATUSES)[number];

export const DIARY_OUTPUT_DOMAINS = [
  "WORK",
  "LEARNING",
  "FITNESS",
  "LIFE",
  "MOOD",
  "REFLECTION",
  "GOAL",
  "GENERAL",
] as const;
export type DiaryOutputDomain = (typeof DIARY_OUTPUT_DOMAINS)[number];

export const DIARY_OUTPUT_DOMAIN_LABELS: Record<DiaryOutputDomain, string> = {
  WORK: "工作",
  LEARNING: "学习",
  FITNESS: "健身",
  LIFE: "生活",
  MOOD: "情绪",
  REFLECTION: "反思",
  GOAL: "目标",
  GENERAL: "综合",
};

export const DIARY_OBSERVATION_KINDS = ["OBSERVATION", "HYPOTHESIS", "SUGGESTION"] as const;
export type DiaryObservationKind = (typeof DIARY_OBSERVATION_KINDS)[number];

export const DIARY_OBSERVATION_KIND_LABELS: Record<DiaryObservationKind, string> = {
  OBSERVATION: "观察",
  HYPOTHESIS: "假设",
  SUGGESTION: "建议",
};

export const DIARY_CONFIDENCES = ["LOW", "MEDIUM", "HIGH"] as const;
export type DiaryConfidence = (typeof DIARY_CONFIDENCES)[number];

export const DIARY_CONFIDENCE_LABELS: Record<DiaryConfidence, string> = {
  LOW: "低",
  MEDIUM: "中",
  HIGH: "高",
};

export const DIARY_EFFORTS = ["LOW", "MEDIUM", "HIGH"] as const;
export type DiaryEffort = (typeof DIARY_EFFORTS)[number];

export const DIARY_EFFORT_LABELS: Record<DiaryEffort, string> = {
  LOW: "小",
  MEDIUM: "中",
  HIGH: "大",
};

export const DIARY_SYNC_MODES = ["incremental", "full"] as const;
export type DiarySyncMode = (typeof DIARY_SYNC_MODES)[number];

export const DIARY_WEBHOOK_STATUSES = ["PENDING", "PROCESSED", "IGNORED", "FAILED"] as const;
export type DiaryWebhookStatus = (typeof DIARY_WEBHOOK_STATUSES)[number];

export const DIARY_EXPORT_FORMATS = ["md", "jsonl"] as const;
export type DiaryExportFormat = (typeof DIARY_EXPORT_FORMATS)[number];

/** 分析与来源数量口径：只用于展示，不代表重要性权重。 */
export const DIARY_SOURCE_LABELS = {
  memos: "Memos 日记",
  work: "工作事实",
  learning: "学习事实",
  fitness: "健身事实",
  reviews: "复盘文本",
} as const;
