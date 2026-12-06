import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import { IMPORT_TABLE_ORDER, importPayloadSchema, type ImportData } from "@/modules/import/schema";
import { evaluateImport } from "@/modules/import/preview";
import type { ImportApplyResult, ImportPreview } from "@/modules/import/types";
import type { ServiceContext } from "./context";

/**
 * 导入服务（phase3-design.md §4）。
 *
 * - 只允许导入到空业务库；owner / 会话 / 审计不参与导入；
 * - 预览不写库；
 * - 应用在单事务内完成，任一步失败整体回滚。
 */

function toDate(value: string): Date {
  return new Date(value);
}

function toDateOrNull(value: string | null): Date | null {
  return value === null ? null : new Date(value);
}

async function countBusinessRows(ctx: ServiceContext): Promise<number> {
  const counts = await ctx.prisma.$transaction([
    ctx.prisma.project.count(),
    ctx.prisma.quickCapture.count(),
    ctx.prisma.task.count(),
    ctx.prisma.milestone.count(),
    ctx.prisma.raidItem.count(),
    ctx.prisma.workLog.count(),
    ctx.prisma.exercise.count(),
    ctx.prisma.workoutSession.count(),
    ctx.prisma.exerciseSet.count(),
    ctx.prisma.bodyMetric.count(),
    ctx.prisma.learningGoal.count(),
    ctx.prisma.studySession.count(),
    ctx.prisma.dailyReview.count(),
    ctx.prisma.weeklyReview.count(),
  ]);
  return counts.reduce((sum, value) => sum + value, 0);
}

async function countBusinessRowsInTransaction(tx: Prisma.TransactionClient): Promise<number> {
  const counts = await Promise.all([
    tx.project.count(),
    tx.quickCapture.count(),
    tx.task.count(),
    tx.milestone.count(),
    tx.raidItem.count(),
    tx.workLog.count(),
    tx.exercise.count(),
    tx.workoutSession.count(),
    tx.exerciseSet.count(),
    tx.bodyMetric.count(),
    tx.learningGoal.count(),
    tx.studySession.count(),
    tx.dailyReview.count(),
    tx.weeklyReview.count(),
  ]);
  return counts.reduce((sum, value) => sum + value, 0);
}

async function insertData(tx: Prisma.TransactionClient, data: ImportData): Promise<void> {
  await tx.project.createMany({
    data: data.projects.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      clientName: row.clientName,
      description: row.description,
      phase: row.phase,
      status: row.status,
      plannedStartAt: toDateOrNull(row.plannedStartAt),
      plannedEndAt: toDateOrNull(row.plannedEndAt),
      actualStartAt: toDateOrNull(row.actualStartAt),
      actualEndAt: toDateOrNull(row.actualEndAt),
      healthNote: row.healthNote,
      archivedAt: toDateOrNull(row.archivedAt),
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.quickCapture.createMany({
    data: data.quickCaptures.map((row) => ({
      id: row.id,
      clientCaptureId: row.clientCaptureId,
      rawText: row.rawText,
      domain: row.domain,
      entryType: row.entryType,
      occurredAt: toDate(row.occurredAt),
      status: row.status,
      projectId: row.projectId,
      source: row.source,
      confirmedAt: toDateOrNull(row.confirmedAt),
      archivedAt: toDateOrNull(row.archivedAt),
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  // 父子任务按层写入：先父后子；预览已排除循环引用，这里不会死循环。
  const remaining = [...data.tasks];
  const inserted = new Set<string>();
  while (remaining.length > 0) {
    const layer = remaining.filter(
      (row) => row.parentTaskId === null || inserted.has(row.parentTaskId),
    );
    if (layer.length === 0) {
      throw AppError.validation("任务父子关系存在循环引用，无法导入");
    }
    await tx.task.createMany({
      data: layer.map((row) => ({
        id: row.id,
        projectId: row.projectId,
        parentTaskId: row.parentTaskId,
        title: row.title,
        description: row.description,
        status: row.status,
        priority: row.priority,
        assigneeLabel: row.assigneeLabel,
        plannedStartAt: toDateOrNull(row.plannedStartAt),
        dueAt: toDateOrNull(row.dueAt),
        completedAt: toDateOrNull(row.completedAt),
        estimateMinutes: row.estimateMinutes,
        actualMinutes: row.actualMinutes,
        tagsJson: row.tagsJson,
        sourceCaptureId: row.sourceCaptureId,
        archivedAt: toDateOrNull(row.archivedAt),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
      })),
    });
    for (const row of layer) {
      inserted.add(row.id);
    }
    const insertedIds = new Set(layer.map((row) => row.id));
    for (let index = remaining.length - 1; index >= 0; index -= 1) {
      if (insertedIds.has(remaining[index]!.id)) {
        remaining.splice(index, 1);
      }
    }
  }

  await tx.milestone.createMany({
    data: data.milestones.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      description: row.description,
      plannedAt: toDateOrNull(row.plannedAt),
      forecastAt: toDateOrNull(row.forecastAt),
      completedAt: toDateOrNull(row.completedAt),
      status: row.status,
      acceptanceCriteria: row.acceptanceCriteria,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.raidItem.createMany({
    data: data.raidItems.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      type: row.type,
      title: row.title,
      description: row.description,
      severity: row.severity,
      likelihood: row.likelihood,
      riskScoreOverride: row.riskScoreOverride,
      ownerLabel: row.ownerLabel,
      status: row.status,
      identifiedAt: toDate(row.identifiedAt),
      targetResolutionAt: toDateOrNull(row.targetResolutionAt),
      mitigation: row.mitigation,
      closureNote: row.closureNote,
      closedAt: toDateOrNull(row.closedAt),
      relatedTaskId: row.relatedTaskId,
      relatedMilestoneId: row.relatedMilestoneId,
      sourceCaptureId: row.sourceCaptureId,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.workLog.createMany({
    data: data.workLogs.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      occurredAt: toDate(row.occurredAt),
      category: row.category,
      content: row.content,
      outcome: row.outcome,
      blocker: row.blocker,
      nextAction: row.nextAction,
      durationMinutes: row.durationMinutes,
      sourceCaptureId: row.sourceCaptureId,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.exercise.createMany({
    data: data.exercises.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      isCustom: row.isCustom,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.workoutSession.createMany({
    data: data.workoutSessions.map((row) => ({
      id: row.id,
      workoutType: row.workoutType,
      occurredAt: toDate(row.occurredAt),
      durationMinutes: row.durationMinutes,
      perceivedEffort: row.perceivedEffort,
      notes: row.notes,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.exerciseSet.createMany({
    data: data.exerciseSets.map((row) => ({
      id: row.id,
      sessionId: row.sessionId,
      exerciseId: row.exerciseId,
      exerciseNameSnapshot: row.exerciseNameSnapshot,
      setOrder: row.setOrder,
      weight: row.weight,
      weightUnit: row.weightUnit,
      reps: row.reps,
      durationSeconds: row.durationSeconds,
      distance: row.distance,
      distanceUnit: row.distanceUnit,
      notes: row.notes,
      createdAt: toDate(row.createdAt),
    })),
  });

  await tx.bodyMetric.createMany({
    data: data.bodyMetrics.map((row) => ({
      id: row.id,
      metricType: row.metricType,
      value: row.value,
      unit: row.unit,
      measuredAt: toDate(row.measuredAt),
      method: row.method,
      notes: row.notes,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.learningGoal.createMany({
    data: data.learningGoals.map((row) => ({
      id: row.id,
      title: row.title,
      subject: row.subject,
      description: row.description,
      status: row.status,
      startAt: toDateOrNull(row.startAt),
      targetAt: toDateOrNull(row.targetAt),
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.studySession.createMany({
    data: data.studySessions.map((row) => ({
      id: row.id,
      goalId: row.goalId,
      occurredAt: toDate(row.occurredAt),
      durationMinutes: row.durationMinutes,
      content: row.content,
      resource: row.resource,
      completionNote: row.completionNote,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.dailyReview.createMany({
    data: data.dailyReviews.map((row) => ({
      id: row.id,
      localDate: row.localDate,
      timezone: row.timezone,
      highlights: row.highlights,
      unfinished: row.unfinished,
      reasons: row.reasons,
      personalNote: row.personalNote,
      aiDraft: row.aiDraft,
      finalText: row.finalText,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });

  await tx.weeklyReview.createMany({
    data: data.weeklyReviews.map((row) => ({
      id: row.id,
      weekStartLocalDate: row.weekStartLocalDate,
      timezone: row.timezone,
      factsJson: row.factsJson,
      aiDraft: row.aiDraft,
      finalText: row.finalText,
      createdAt: toDate(row.createdAt),
      updatedAt: toDate(row.updatedAt),
    })),
  });
}

export const importService = {
  async preview(input: unknown, ctx: ServiceContext): Promise<ImportPreview> {
    const existingRows = await countBusinessRows(ctx);
    return evaluateImport(input, existingRows);
  },

  async apply(input: unknown, ctx: ServiceContext): Promise<ImportApplyResult> {
    // 先做一次无库校验，避免在事务里做无谓的写前检查。
    const parsed = importPayloadSchema.safeParse(input);
    if (!parsed.success) {
      throw AppError.validation(
        "导入数据未通过校验",
        { errors: parsed.error.issues.slice(0, 20).map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })) },
      );
    }

    return ctx.prisma.$transaction(async (tx) => {
      const existingRows = await countBusinessRowsInTransaction(tx);
      if (existingRows > 0) {
        throw AppError.conflict("仅支持导入到空库；请先备份并清空数据");
      }

      const preview = evaluateImport(input, 0);
      if (!preview.valid) {
        throw AppError.validation("导入数据未通过校验", { errors: preview.errors });
      }

      await insertData(tx, parsed.data.data);

      const counts: Record<string, number> = {};
      for (const table of IMPORT_TABLE_ORDER) {
        counts[table] = parsed.data.data[table].length;
      }
      const total = Object.values(counts).reduce((sum, value) => sum + value, 0);

      await tx.auditEvent.create({
        data: {
          action: "DATA_IMPORTED",
          entityType: "Database",
          entityId: randomUUID(),
          actor: ctx.actor,
          afterJson: JSON.stringify(counts),
        },
      });

      return { counts, total };
    });
  },
};
