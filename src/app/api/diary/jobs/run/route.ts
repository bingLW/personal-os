import { timingSafeEqual } from "node:crypto";
import { localMonthRange, localWeekRange, toLocalDate } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import { createRouteHandler } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { serverEnv } from "@/lib/env";
import type { DiaryJobResultDto } from "@/modules/diary/dto";
import { diaryJobInputSchema, type DiaryJob } from "@/modules/diary/schemas";
import { createDiaryAnalysisService } from "@/server/diary/analysis/analysis-service";
import { createDiarySyncService } from "@/server/diary/sync-service";
import { createServiceContext } from "@/server/services/context";

/**
 * POST /api/diary/jobs/run — 定时任务入口（同步 / 自动分析）。
 *
 * 鉴权只认 `Authorization: Bearer <DIARY_JOB_SECRET>`：
 * - 不接受 Cookie 会话，避免浏览器被 CSRF 触发；
 * - 密钥缺失或错误一律 401；
 * - 密钥不出现在 URL、日志或响应体里。
 */

function assertJobSecret(req: Request): void {
  const expected = serverEnv.DIARY_JOB_SECRET;
  if (expected === "") {
    throw AppError.serviceUnavailable("定时任务未配置 DIARY_JOB_SECRET");
  }
  const header = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) {
    throw AppError.unauthenticated("需要 Bearer 任务密钥");
  }
  const provided = header.slice(prefix.length).trim();
  const left = Buffer.from(provided, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw AppError.unauthenticated("任务密钥不正确");
  }
}

function periodFor(
  job: Exclude<DiaryJob, "sync">,
  today: string,
  timeZone: string,
): { analysisType: "DAILY" | "WEEKLY" | "MONTHLY"; periodStart: string; periodEnd: string } {
  if (job === "daily-analysis") {
    return { analysisType: "DAILY", periodStart: today, periodEnd: today };
  }
  if (job === "weekly-analysis") {
    const range = localWeekRange(today, timeZone, 1);
    return {
      analysisType: "WEEKLY",
      periodStart: range.startLocalDate,
      periodEnd: range.endLocalDate,
    };
  }
  const range = localMonthRange(today, timeZone);
  return {
    analysisType: "MONTHLY",
    periodStart: range.startLocalDate,
    periodEnd: range.endLocalDate,
  };
}

export const POST = createRouteHandler(async (req) => {
  assertJobSecret(req);
  const input = diaryJobInputSchema.parse(await readJsonBody(req));

  const ctx = createServiceContext({
    timeZone: serverEnv.DEFAULT_TIMEZONE,
    actor: "SYSTEM",
  });
  // 每个出口取实际完成时间，避免把入口时间当作 finishedAt。
  const finishedAt = (): string => new Date().toISOString();

  if (input.job === "sync") {
    const sync = await createDiarySyncService().sync("incremental", ctx);
    const result: DiaryJobResultDto = {
      job: input.job,
      ok: sync.complete,
      skippedReason: null,
      sync,
      analysisRunId: null,
      finishedAt: finishedAt(),
    };
    return ok(result);
  }

  if (serverEnv.DIARY_AUTO_ANALYSIS_ENABLED !== "true") {
    const skipped: DiaryJobResultDto = {
      job: input.job,
      ok: false,
      skippedReason: "自动分析未启用（DIARY_AUTO_ANALYSIS_ENABLED）",
      sync: null,
      analysisRunId: null,
      finishedAt: finishedAt(),
    };
    return ok(skipped);
  }

  const today = toLocalDate(ctx.now, ctx.timeZone);
  const period = periodFor(input.job, today, ctx.timeZone);
  const service = createDiaryAnalysisService();
  try {
    const preview = await service.preview(
      {
        analysisType: period.analysisType,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        includePersonalOSContext: true,
        includeBodyMetrics: false,
        includeReviewText: false,
        question: null,
      },
      ctx,
      { weekStartsOn: 1 },
    );
    const generated = await service.generate(
      {
        analysisType: period.analysisType,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        includePersonalOSContext: true,
        includeBodyMetrics: false,
        includeReviewText: false,
        question: null,
        contextHash: preview.contextHash,
        confirm: true,
      },
      ctx,
      { weekStartsOn: 1 },
    );
    const result: DiaryJobResultDto = {
      job: input.job,
      ok: true,
      skippedReason: null,
      sync: null,
      analysisRunId: generated.run.id,
      finishedAt: finishedAt(),
    };
    return ok(result);
  } catch (error) {
    if (error instanceof AppError) {
      const skipped: DiaryJobResultDto = {
        job: input.job,
        ok: false,
        skippedReason:
          error.code === "AI_CONTEXT_TOO_LARGE" || error.code === "DIARY_AI_DISABLED"
            ? error.message
            : null,
        sync: null,
        analysisRunId: null,
        finishedAt: finishedAt(),
      };
      if (skipped.skippedReason !== null) {
        return ok(skipped);
      }
    }
    throw error;
  }
});
