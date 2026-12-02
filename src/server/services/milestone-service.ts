import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toMilestoneDto, type MilestoneDto } from "@/modules/work/dto/milestone";
import type {
  CreateMilestoneInput,
  ListMilestonesQuery,
  UpdateMilestoneInput,
} from "@/modules/work/schemas/milestone";
import { milestoneRepository } from "@/server/repositories/milestone-repository";
import { createServiceContext, type ServiceContext } from "./context";

/** Milestone 服务（phase1-design.md §3.3）：三日期独立，日期变更逐项审计。 */

export type { CreateMilestoneInput, UpdateMilestoneInput, ListMilestonesQuery, MilestoneDto };

const ACTIVITY_SUMMARY_LIMIT = 200;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function sameInstant(a: Date | null | undefined, b: Date | null | undefined): boolean {
  if (a === undefined || b === undefined) {
    return false;
  }
  if (a === null || b === null) {
    return a === b;
  }
  return a.getTime() === b.getTime();
}

export const milestoneService = {
  async list(
    query: ListMilestonesQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<MilestoneDto>> {
    const conditions = [];
    if (query.projectId !== undefined) {
      conditions.push({ projectId: query.projectId });
    }
    if (query.status !== undefined) {
      conditions.push({ status: query.status });
    }
    const page = await milestoneRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((milestone) => toMilestoneDto(milestone, ctx.timeZone)),
      meta: page.meta,
    };
  },

  async getById(id: string, ctx: ServiceContext = createServiceContext()): Promise<MilestoneDto> {
    const milestone = await milestoneRepository.findById(id, ctx);
    if (milestone === null) {
      throw AppError.notFound("里程碑不存在");
    }
    return toMilestoneDto(milestone, ctx.timeZone);
  },

  async create(
    input: CreateMilestoneInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<MilestoneDto> {
    const project = await ctx.prisma.project.findUnique({
      where: { id: input.projectId },
      select: { id: true, archivedAt: true },
    });
    if (project === null) {
      throw AppError.notFound("项目不存在");
    }
    if (project.archivedAt !== null) {
      throw AppError.conflict("不能向已归档的项目添加里程碑");
    }

    const created = await milestoneRepository.create(input, ctx);
    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "MILESTONE_CREATED",
        summary: created.name.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "Milestone",
        entityId: created.id,
      },
    });
    return toMilestoneDto(created, ctx.timeZone);
  },

  /**
   * 只写 patch 里出现的日期，不做任何"同步到 plannedAt"的逻辑。
   * 只有实际变化的日期字段进审计 before/after。
   */
  async update(
    id: string,
    patch: UpdateMilestoneInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<MilestoneDto> {
    const current = await milestoneRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("里程碑不存在");
    }

    const before: Record<string, string | null> = {};
    const after: Record<string, string | null> = {};
    if (patch.plannedAt !== undefined && !sameInstant(current.plannedAt, patch.plannedAt)) {
      before.plannedAt = iso(current.plannedAt);
      after.plannedAt = iso(patch.plannedAt);
    }
    if (patch.forecastAt !== undefined && !sameInstant(current.forecastAt, patch.forecastAt)) {
      before.forecastAt = iso(current.forecastAt);
      after.forecastAt = iso(patch.forecastAt);
    }

    const updated = await milestoneRepository.update(id, patch, ctx);

    if (Object.keys(after).length > 0) {
      await ctx.recordAudit({
        action: "MILESTONE_DATE_CHANGED",
        entityType: "Milestone",
        entityId: id,
        actor: ctx.actor,
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify(after),
      });
      await ctx.prisma.activityEvent.create({
        data: {
          domain: "WORK",
          eventType: "MILESTONE_DATE_CHANGED",
          summary: `${updated.name}：${Object.keys(after).join("、")} 变更`.slice(0, ACTIVITY_SUMMARY_LIMIT),
          occurredAt: ctx.now,
          entityType: "Milestone",
          entityId: id,
        },
      });
    }

    return toMilestoneDto(updated, ctx.timeZone);
  },

  /** 只写 completedAt + status=ACHIEVED，plannedAt / forecastAt 保持原值。 */
  async complete(
    id: string,
    input: { completedAt?: Date },
    ctx: ServiceContext = createServiceContext(),
  ): Promise<MilestoneDto> {
    const current = await milestoneRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("里程碑不存在");
    }
    const completedAt = input.completedAt ?? ctx.now;
    const updated = await milestoneRepository.complete(id, completedAt, ctx);

    await ctx.recordAudit({
      action: "MILESTONE_COMPLETED",
      entityType: "Milestone",
      entityId: id,
      actor: ctx.actor,
      beforeJson: JSON.stringify({ completedAt: iso(current.completedAt), status: current.status }),
      afterJson: JSON.stringify({ completedAt: iso(updated.completedAt), status: updated.status }),
    });
    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "MILESTONE_COMPLETED",
        summary: `${updated.name} 已达成`.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "Milestone",
        entityId: id,
      },
    });

    return toMilestoneDto(updated, ctx.timeZone);
  },
};
