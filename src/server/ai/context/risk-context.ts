import "server-only";
import { toLocalDate } from "@/lib/dates";
import type { ServiceContext } from "@/server/services/context";
import { finalizeContext, type BuiltContext } from "./common";

/**
 * 风险提示上下文（Phase 4 §2.1 / P4-D10）。
 *
 * 输入全部来自服务端确定性查询：未关闭 RAID、逾期任务、30 天内到期或已逾期的里程碑。
 * 每条事实带 `kind:id` 形式的事实 id，模型输出的 `factRefs` 必须落在该集合内。
 * 不含任何自由文本记录（快速记录 / 工作日志），避免把大段个人内容送给模型。
 */

const EXCLUDED = [
  "owner.email",
  "owner.passwordHash",
  "session",
  "auditEvent",
  "captures",
  "workLogs",
  "studySessions",
  "exerciseSets",
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const RAID_TAKE = 20;
const TASK_TAKE = 20;
const MILESTONE_TAKE = 10;
const HORIZON_DAYS = 30;

const CLOSED_RAID_STATUSES = ["CLOSED", "ACCEPTED"] as const;
const CLOSED_TASK_STATUSES = ["DONE", "CANCELLED"] as const;
const CLOSED_MILESTONE_STATUSES = ["ACHIEVED", "CANCELLED"] as const;

function overdueDays(now: Date, due: Date | null): number | null {
  if (due === null) {
    return null;
  }
  return Math.max(0, Math.floor((now.getTime() - due.getTime()) / DAY_MS));
}

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

export async function buildRiskContext(ctx: ServiceContext): Promise<BuiltContext> {
  const horizon = new Date(ctx.now.getTime() + HORIZON_DAYS * DAY_MS);

  const [raids, tasks, milestones] = await Promise.all([
    ctx.prisma.raidItem.findMany({
      where: { status: { notIn: [...CLOSED_RAID_STATUSES] } },
      orderBy: [{ identifiedAt: "asc" }],
      take: RAID_TAKE,
      select: {
        id: true,
        type: true,
        severity: true,
        status: true,
        title: true,
        identifiedAt: true,
        targetResolutionAt: true,
        project: { select: { name: true } },
      },
    }),
    ctx.prisma.task.findMany({
      where: {
        archivedAt: null,
        status: { notIn: [...CLOSED_TASK_STATUSES] },
        dueAt: { lt: ctx.now },
      },
      orderBy: [{ dueAt: "asc" }],
      take: TASK_TAKE,
      select: {
        id: true,
        title: true,
        dueAt: true,
        status: true,
        project: { select: { name: true } },
      },
    }),
    ctx.prisma.milestone.findMany({
      where: {
        completedAt: null,
        status: { notIn: [...CLOSED_MILESTONE_STATUSES] },
        OR: [{ forecastAt: { lte: horizon } }, { plannedAt: { lte: horizon } }],
      },
      orderBy: [{ forecastAt: "asc" }],
      take: MILESTONE_TAKE,
      select: {
        id: true,
        name: true,
        status: true,
        plannedAt: true,
        forecastAt: true,
        project: { select: { name: true } },
      },
    }),
  ]);

  const facts = [
    ...raids.map((raid) => ({
      id: `raid:${raid.id}`,
      kind: "raid" as const,
      type: raid.type,
      severity: raid.severity,
      status: raid.status,
      title: raid.title,
      projectName: raid.project?.name ?? null,
      identifiedLocalDate: toLocalDate(raid.identifiedAt, ctx.timeZone),
      ageDays: Math.max(0, Math.floor((ctx.now.getTime() - raid.identifiedAt.getTime()) / DAY_MS)),
      targetResolutionAt: isoOrNull(raid.targetResolutionAt),
      overdueDays: overdueDays(ctx.now, raid.targetResolutionAt),
    })),
    ...tasks.map((task) => ({
      id: `task:${task.id}`,
      kind: "task" as const,
      title: task.title,
      status: task.status,
      projectName: task.project?.name ?? null,
      dueAt: isoOrNull(task.dueAt),
      overdueDays: overdueDays(ctx.now, task.dueAt),
    })),
    ...milestones.map((milestone) => ({
      id: `milestone:${milestone.id}`,
      kind: "milestone" as const,
      title: milestone.name,
      status: milestone.status,
      projectName: milestone.project?.name ?? null,
      plannedAt: isoOrNull(milestone.plannedAt),
      forecastAt: isoOrNull(milestone.forecastAt),
      overdueDays: overdueDays(ctx.now, milestone.forecastAt ?? milestone.plannedAt),
    })),
  ];

  const payload = {
    todayLocalDate: toLocalDate(ctx.now, ctx.timeZone),
    timeZone: ctx.timeZone,
    facts,
  };

  return finalizeContext(payload, EXCLUDED, {
    factIds: facts.map((fact) => fact.id),
  });
}
