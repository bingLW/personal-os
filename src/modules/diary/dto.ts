import type {
  DiaryAnalysisStatus,
  DiaryAnalysisType,
  DiaryConfidence,
  DiaryEffort,
  DiaryObservationKind,
  DiaryOutputDomain,
} from "./enums";

/** 日记条目列表/详情 DTO。内容仅通过 Owner 认证的接口返回。 */
export type DiaryEntryDto = {
  id: string;
  memosName: string;
  localDate: string;
  summary: string;
  tags: string[];
  attachmentCount: number;
  createTime: string;
  updateTime: string;
  displayTime: string | null;
  contentHash: string;
};

export type DiaryEntryDetailDto = DiaryEntryDto & {
  content: string;
  attachments: DiaryAttachmentDto[];
  visibility: string | null;
  creatorName: string | null;
  deletedAt: string | null;
  memoWebUrl: string | null;
};

export type DiaryAttachmentDto = {
  name: string;
  type: string | null;
  size: number | null;
};

export type DiaryEntriesPageDto = {
  items: DiaryEntryDto[];
  nextCursor: string | null;
};

export type DiaryStatusDto = {
  syncEnabled: boolean;
  configured: boolean;
  connected: boolean;
  aiEnabled: boolean;
  baseUrlHost: string | null;
  apiBasePath: string;
  lastIncrementalSyncAt: string | null;
  lastFullSyncAt: string | null;
  lastSuccessfulFullSyncAt: string | null;
  memoCount: number;
  deletedCount: number;
  pendingWebhookEvents: number;
  lastErrorCode: string | null;
  syncStatus: string;
};

export type DiaryConnectionTestDto = {
  connected: boolean;
  baseUrlHost: string | null;
  apiBasePath: string;
  accountLabel: string | null;
  message: string;
  errorCode: string | null;
};

export type DiarySyncResultDto = {
  mode: "incremental" | "full";
  created: number;
  updated: number;
  unchanged: number;
  tombstoned: number;
  failed: number;
  skipped: number;
  complete: boolean;
  startedAt: string;
  finishedAt: string;
  errorCode: string | null;
};

export type DiaryAnalyticsBucketDto = {
  key: string;
  count: number;
};

export type DiaryAnalyticsDto = {
  from: string;
  to: string;
  groupBy: "day" | "week" | "month";
  totalEntries: number;
  activeDays: number;
  entriesByDay: { localDate: string; count: number }[];
  entriesByTag: { tag: string; count: number }[];
  entriesByDomain: { domain: string; label: string; count: number; sourceLabel: string }[];
  firstEntryDate: string | null;
  lastEntryDate: string | null;
  deletedCount: number;
  timeZone: string;
};

export type DiaryAnalysisPreviewDto = {
  analysisType: DiaryAnalysisType;
  periodStart: string;
  periodEnd: string;
  timezone: string;
  promptVersion: string;
  model: string;
  context: unknown;
  contextHash: string;
  maskedCount: number;
  excluded: string[];
  counts: {
    memos: number;
    work: number;
    learning: number;
    fitness: number;
    reviews: number;
  };
  omittedCount: number;
  wasTruncated: boolean;
  chunkCount: number;
  maxChars: number;
  warnings: string[];
};

export type DiaryObservationDto = {
  claim: string;
  kind: DiaryObservationKind;
  confidence: DiaryConfidence;
  evidenceRefs: string[];
  limitations: string;
};

export type DiarySectionDto = {
  domain: DiaryOutputDomain;
  summary: string;
  evidenceRefs: string[];
};

export type DiaryOpenLoopDto = {
  item: string;
  evidenceRefs: string[];
};

export type DiarySuggestionDto = {
  action: string;
  rationale: string;
  evidenceRefs: string[];
  effort: DiaryEffort;
};

export type DiaryCoverageDto = {
  includedMemoCount: number;
  omittedCount: number;
  wasTruncated: boolean;
  chunkCount: number;
  limitations: string[];
};

export type DiaryAnalysisResultDto = {
  title: string;
  executiveSummary: string;
  sections: DiarySectionDto[];
  observations: DiaryObservationDto[];
  openLoops: DiaryOpenLoopDto[];
  suggestions: DiarySuggestionDto[];
  coverage: DiaryCoverageDto;
};

export type DiaryAnalysisRunDto = {
  id: string;
  analysisType: DiaryAnalysisType;
  periodStart: string;
  periodEnd: string;
  timezone: string;
  status: DiaryAnalysisStatus;
  model: string;
  promptVersion: string;
  contextHash: string;
  memosCount: number;
  workFactsCount: number;
  learningFactsCount: number;
  fitnessFactsCount: number;
  omittedCount: number;
  wasTruncated: boolean;
  result: DiaryAnalysisResultDto;
  sourceRefs: string[];
  createdAt: string;
};

export type DiaryAnalysisRunSummaryDto = {
  id: string;
  analysisType: DiaryAnalysisType;
  periodStart: string;
  periodEnd: string;
  status: DiaryAnalysisStatus;
  model: string;
  memosCount: number;
  omittedCount: number;
  wasTruncated: boolean;
  title: string;
  createdAt: string;
};

export type DiaryAnalysisListDto = {
  items: DiaryAnalysisRunSummaryDto[];
  nextCursor: string | null;
};

export type DiaryJobResultDto = {
  job: string;
  ok: boolean;
  skippedReason: string | null;
  sync: DiarySyncResultDto | null;
  analysisRunId: string | null;
  finishedAt: string;
};
