import "server-only";
import { toLocalDate } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import {
  diaryAnalysisModelOutputSchema,
  type DiaryAnalysisModelOutput,
} from "@/modules/diary/analysis-schema";
import type {
  DiaryAnalysisListDto,
  DiaryAnalysisPreviewDto,
  DiaryAnalysisResultDto,
  DiaryAnalysisRunDto,
  DiaryAnalysisRunSummaryDto,
} from "@/modules/diary/dto";
import {
  decodeDiaryCursor,
  encodeDiaryCursor,
  type DiaryAnalysisGenerateInput,
  type DiaryAnalysisListQuery,
  type DiaryAnalysisPreviewInput,
} from "@/modules/diary/schemas";
import { validateAnalysisPeriod } from "@/modules/diary/rules/period";
import { stripCodeFence } from "@/server/ai/prompts";
import {
  createOpenAiCompatibleProvider,
  type AiProvider,
} from "@/server/ai/provider";
import type { ServiceContext } from "@/server/services/context";
import {
  diaryAiConfigFromEnv,
  type DiaryAiResolution,
} from "@/server/diary/ai-config";
import {
  createDiaryContextBuilder,
  DIARY_PROMPT_VERSION,
  type DiaryBuiltContext,
} from "./context";
import { buildDiaryAnalysisPrompt } from "./prompt";

/**
 * 日记分析编排（PDS-4）。
 *
 * preview 只构建/脱敏上下文并返回 hash；generate 必须带同一 hash。
 * 模型输出经严格 schema + ref 白名单过滤后**只**写入 `DiaryAnalysisRun`，
 * 不触碰 Memos 镜像、工作/学习/健身/复盘等任何业务事实。
 */

export type DiaryAnalysisDeps = {
  resolution?: DiaryAiResolution;
  provider?: AiProvider;
  maxChars?: number;
};

type AnalysisOptions = { weekStartsOn: number; signal?: AbortSignal };

function assertEnabled(resolution: DiaryAiResolution): asserts resolution is DiaryAiResolution & {
  enabled: true;
  ai: Extract<DiaryAiResolution["ai"], { enabled: true }>;
} {
  if (resolution.enabled) {
    return;
  }
  if (resolution.reason === "disabled") {
    throw new AppError("DIARY_AI_DISABLED", "日记 AI 分析未启用，请在服务端开启 DIARY_AI_ENABLED");
  }
  throw AppError.aiUnavailable("AI 服务未启用或配置不完整，日记分析暂不可用");
}

function parseModelJson(text: string): unknown {
  try {
    return JSON.parse(stripCodeFence(text)) as unknown;
  } catch {
    throw AppError.aiOutputInvalid("AI 返回内容不是合法 JSON");
  }
}

function uniqueValidRefs(
  refs: readonly string[],
  allowed: ReadonlySet<string>,
): { refs: string[]; dropped: number } {
  const result: string[] = [];
  let dropped = 0;
  for (const ref of refs) {
    if (!allowed.has(ref)) {
      dropped += 1;
      continue;
    }
    if (!result.includes(ref)) {
      result.push(ref);
    }
  }
  return { refs: result, dropped };
}

/** 丢弃无有效证据的条目，保证响应里每一条结论都能回溯到输入。 */
function sanitizeOutput(
  output: DiaryAnalysisModelOutput,
  allowed: ReadonlySet<string>,
): { output: DiaryAnalysisModelOutput; droppedRefs: number; droppedItems: number } {
  let droppedRefs = 0;
  let droppedItems = 0;

  const sections = output.sections.flatMap((section) => {
    const filtered = uniqueValidRefs(section.evidenceRefs, allowed);
    droppedRefs += filtered.dropped;
    if (filtered.refs.length === 0) {
      droppedItems += 1;
      return [];
    }
    return [{ ...section, evidenceRefs: filtered.refs }];
  });

  const observations = output.observations.flatMap((observation) => {
    const filtered = uniqueValidRefs(observation.evidenceRefs, allowed);
    droppedRefs += filtered.dropped;
    if (filtered.refs.length === 0) {
      droppedItems += 1;
      return [];
    }
    return [{ ...observation, evidenceRefs: filtered.refs }];
  });

  const openLoops = output.openLoops.flatMap((loop) => {
    const filtered = uniqueValidRefs(loop.evidenceRefs, allowed);
    droppedRefs += filtered.dropped;
    if (filtered.refs.length === 0) {
      droppedItems += 1;
      return [];
    }
    return [{ ...loop, evidenceRefs: filtered.refs }];
  });

  const suggestions = output.suggestions.flatMap((suggestion) => {
    const filtered = uniqueValidRefs(suggestion.evidenceRefs, allowed);
    droppedRefs += filtered.dropped;
    if (filtered.refs.length === 0) {
      droppedItems += 1;
      return [];
    }
    return [{ ...suggestion, evidenceRefs: filtered.refs }];
  });

  return {
    output: {
      title: output.title,
      executiveSummary: output.executiveSummary,
      sections,
      observations,
      openLoops,
      suggestions,
    },
    droppedRefs,
    droppedItems,
  };
}

function toResult(
  output: DiaryAnalysisModelOutput,
  built: DiaryBuiltContext,
): DiaryAnalysisResultDto {
  return {
    ...output,
    coverage: {
      includedMemoCount: built.counts.memos,
      omittedCount: built.omittedCount,
      wasTruncated: built.wasTruncated,
      chunkCount: built.chunkCount,
      limitations:
        built.warnings.length > 0
          ? built.warnings
          : ["结论仅基于所选区间与已纳入来源，不代表完整生活全貌"],
    },
  };
}

function parseResultJson(raw: string): DiaryAnalysisResultDto {
  const parsed = JSON.parse(raw) as DiaryAnalysisResultDto;
  return parsed;
}

export function createDiaryAnalysisService(deps: DiaryAnalysisDeps = {}) {
  const resolution = deps.resolution ?? diaryAiConfigFromEnv();
  const buildContext = createDiaryContextBuilder({ maxChars: deps.maxChars });

  function assertPeriod(
    input: { analysisType: DiaryAnalysisPreviewInput["analysisType"]; periodStart: string; periodEnd: string },
    ctx: ServiceContext,
    weekStartsOn: number,
  ): void {
    const today = toLocalDate(ctx.now, ctx.timeZone);
    const message = validateAnalysisPeriod(
      { analysisType: input.analysisType, periodStart: input.periodStart, periodEnd: input.periodEnd },
      { weekStartsOn, today },
    );
    if (message !== null) {
      throw AppError.validation(message);
    }
  }

  function providerFor(ai: Extract<DiaryAiResolution["ai"], { enabled: true }>): AiProvider {
    return deps.provider ?? createOpenAiCompatibleProvider(ai);
  }

  return {
    async preview(
      input: DiaryAnalysisPreviewInput,
      ctx: ServiceContext,
      options: AnalysisOptions,
    ): Promise<DiaryAnalysisPreviewDto> {
      assertEnabled(resolution);
      assertPeriod(input, ctx, options.weekStartsOn);

      const built = await buildContext(
        {
          analysisType: input.analysisType,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          includePersonalOSContext: input.includePersonalOSContext,
          includeBodyMetrics: input.includeBodyMetrics,
          includeReviewText: input.includeReviewText,
          question: input.question,
        },
        ctx,
      );

      return {
        analysisType: input.analysisType,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        timezone: ctx.timeZone,
        promptVersion: built.promptVersion,
        model: resolution.ai.model,
        context: built.payload,
        contextHash: built.contextHash,
        maskedCount: built.maskedCount,
        excluded: [...built.excluded],
        counts: built.counts,
        omittedCount: built.omittedCount,
        wasTruncated: built.wasTruncated,
        chunkCount: built.chunkCount,
        maxChars: built.maxChars,
        warnings: built.warnings,
      };
    },

    async generate(
      input: DiaryAnalysisGenerateInput,
      ctx: ServiceContext,
      options: AnalysisOptions,
    ): Promise<{ run: DiaryAnalysisRunDto; droppedRefs: number; droppedItems: number }> {
      assertEnabled(resolution);
      assertPeriod(input, ctx, options.weekStartsOn);

      const built = await buildContext(
        {
          analysisType: input.analysisType,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          includePersonalOSContext: input.includePersonalOSContext,
          includeBodyMetrics: input.includeBodyMetrics,
          includeReviewText: input.includeReviewText,
          question: input.question,
        },
        ctx,
      );

      if (built.contextHash !== input.contextHash) {
        throw AppError.contextChanged();
      }

      const provider = providerFor(resolution.ai);
      const prompt = buildDiaryAnalysisPrompt(built.payload);
      const startedAt = Date.now();
      const completion = await provider.complete(
        prompt,
        // provider 自身合并超时；这里的 signal 仅用于调用方取消。
        options.signal ?? new AbortController().signal,
      );
      const durationMs = Date.now() - startedAt;

      const schemaResult = diaryAnalysisModelOutputSchema.safeParse(parseModelJson(completion.text));
      if (!schemaResult.success) {
        throw AppError.aiOutputInvalid("AI 返回结构与日记分析要求不符");
      }

      const allowed = new Set(built.sourceRefs);
      const sanitized = sanitizeOutput(schemaResult.data, allowed);
      const result = toResult(sanitized.output, built);
      const sourceRefs = [
        ...new Set(
          result.sections
            .flatMap((section) => section.evidenceRefs)
            .concat(result.observations.flatMap((item) => item.evidenceRefs))
            .concat(result.openLoops.flatMap((item) => item.evidenceRefs))
            .concat(result.suggestions.flatMap((item) => item.evidenceRefs)),
        ),
      ];

      const model = resolution.ai.model;
      const created = await ctx.prisma.diaryAnalysisRun.create({
        data: {
          analysisType: input.analysisType,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          timezone: ctx.timeZone,
          status: "GENERATED",
          model,
          promptVersion: DIARY_PROMPT_VERSION,
          contextHash: built.contextHash,
          memosCount: built.counts.memos,
          workFactsCount: built.counts.work,
          learningFactsCount: built.counts.learning,
          fitnessFactsCount: built.counts.fitness,
          omittedCount: built.omittedCount,
          wasTruncated: built.wasTruncated,
          resultJson: JSON.stringify(result),
          sourceRefsJson: JSON.stringify(sourceRefs),
        },
      });

      await ctx.recordAudit({
        action: "DIARY_ANALYSIS_GENERATED",
        entityType: "DiaryAnalysisRun",
        entityId: created.id,
        actor: "AI_PROPOSAL",
        afterJson: JSON.stringify({
          analysisType: input.analysisType,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          model,
          durationMs,
          memosCount: built.counts.memos,
          omittedCount: built.omittedCount,
          droppedRefs: sanitized.droppedRefs,
        }),
      });

      return {
        run: {
          id: created.id,
          analysisType: input.analysisType,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          timezone: created.timezone,
          status: "GENERATED",
          model,
          promptVersion: created.promptVersion,
          contextHash: created.contextHash,
          memosCount: created.memosCount,
          workFactsCount: created.workFactsCount,
          learningFactsCount: created.learningFactsCount,
          fitnessFactsCount: created.fitnessFactsCount,
          omittedCount: created.omittedCount,
          wasTruncated: created.wasTruncated,
          result,
          sourceRefs,
          createdAt: created.createdAt.toISOString(),
        },
        droppedRefs: sanitized.droppedRefs,
        droppedItems: sanitized.droppedItems,
      };
    },

    async list(
      query: DiaryAnalysisListQuery,
      ctx: ServiceContext,
    ): Promise<DiaryAnalysisListDto> {
      const offset = decodeDiaryCursor(query.cursor);
      const rows = await ctx.prisma.diaryAnalysisRun.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: query.limit + 1,
        select: {
          id: true,
          analysisType: true,
          periodStart: true,
          periodEnd: true,
          status: true,
          model: true,
          memosCount: true,
          omittedCount: true,
          wasTruncated: true,
          resultJson: true,
          createdAt: true,
        },
      });
      const hasMore = rows.length > query.limit;
      const items: DiaryAnalysisRunSummaryDto[] = rows.slice(0, query.limit).map((row) => {
        let title = "";
        try {
          title = parseResultJson(row.resultJson).title;
        } catch {
          title = "";
        }
        return {
          id: row.id,
          analysisType: row.analysisType as DiaryAnalysisRunSummaryDto["analysisType"],
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          status: row.status as DiaryAnalysisRunSummaryDto["status"],
          model: row.model,
          memosCount: row.memosCount,
          omittedCount: row.omittedCount,
          wasTruncated: row.wasTruncated,
          title,
          createdAt: row.createdAt.toISOString(),
        };
      });
      return { items, nextCursor: hasMore ? encodeDiaryCursor(offset + items.length) : null };
    },

    async get(id: string, ctx: ServiceContext): Promise<DiaryAnalysisRunDto | null> {
      const row = await ctx.prisma.diaryAnalysisRun.findUnique({ where: { id } });
      if (row === null) {
        return null;
      }
      return {
        id: row.id,
        analysisType: row.analysisType as DiaryAnalysisRunDto["analysisType"],
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        timezone: row.timezone,
        status: row.status as DiaryAnalysisRunDto["status"],
        model: row.model,
        promptVersion: row.promptVersion,
        contextHash: row.contextHash,
        memosCount: row.memosCount,
        workFactsCount: row.workFactsCount,
        learningFactsCount: row.learningFactsCount,
        fitnessFactsCount: row.fitnessFactsCount,
        omittedCount: row.omittedCount,
        wasTruncated: row.wasTruncated,
        result: parseResultJson(row.resultJson),
        sourceRefs: JSON.parse(row.sourceRefsJson) as string[],
        createdAt: row.createdAt.toISOString(),
      };
    },
  };
}

export type DiaryAnalysisService = ReturnType<typeof createDiaryAnalysisService>;
