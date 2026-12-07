import "server-only";
import { toLocalDate } from "@/lib/dates";
import { AppError } from "@/lib/errors/app-error";
import type { ServiceContext } from "@/server/services/context";
import { finalizeContext, type BuiltContext } from "./common";

/**
 * 快速记录分类上下文（Phase 4 §2.1）。
 *
 * 只发送：原文、现有领域、发生日期、入口类型、现有项目 id、候选项目 id+名称。
 * 不发送：owner 账户 / Session / 审计 / 其它快速记录 / 已有建议。
 */

const EXCLUDED = [
  "owner.email",
  "owner.passwordHash",
  "session",
  "auditEvent",
  "suggestionJson",
  "otherCaptures",
  "project.description",
] as const;

const MAX_PROJECTS = 100;

export async function buildCaptureContext(
  captureId: string,
  ctx: ServiceContext,
): Promise<BuiltContext> {
  const capture = await ctx.prisma.quickCapture.findUnique({
    where: { id: captureId },
    select: {
      rawText: true,
      domain: true,
      entryType: true,
      occurredAt: true,
      projectId: true,
    },
  });
  if (capture === null) {
    throw AppError.notFound("快速记录不存在");
  }

  const projects = await ctx.prisma.project.findMany({
    where: { archivedAt: null },
    orderBy: { name: "asc" },
    take: MAX_PROJECTS,
    select: { id: true, name: true },
  });

  const payload = {
    capture: {
      rawText: capture.rawText,
      currentDomain: capture.domain,
      occurredLocalDate: toLocalDate(capture.occurredAt, ctx.timeZone),
      entryType: capture.entryType,
      currentProjectId: capture.projectId,
    },
    candidateProjects: projects.map((project) => ({ id: project.id, name: project.name })),
  };

  return finalizeContext(payload, EXCLUDED, {
    candidateProjectIds: projects.map((project) => project.id),
  });
}
