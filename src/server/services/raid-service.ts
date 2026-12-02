import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import type { RaidType } from "@/modules/work/enums";
import { toRaidItemDto, type RaidItemDto } from "@/modules/work/dto/raid";
import type {
  CreateRaidInput,
  ListRaidQuery,
  UpdateRaidInput,
} from "@/modules/work/schemas/raid";
import { raidRepository } from "@/server/repositories/raid-repository";
import { createServiceContext, type ServiceContext } from "./context";

/** RAID 服务（phase1-design.md §3.4）：评分只作用于 RISK，override 有人工依据。 */

export type { CreateRaidInput, UpdateRaidInput, ListRaidQuery, RaidItemDto };

const ACTIVITY_SUMMARY_LIMIT = 200;

function assertScoringAllowed(
  type: RaidType,
  input: { likelihood?: unknown; riskScoreOverride?: unknown },
): void {
  if (type === "RISK") {
    return;
  }
  if (input.likelihood !== undefined || input.riskScoreOverride !== undefined) {
    throw AppError.validation("只有 RISK 允许 likelihood 或人工评分", {
      field: "likelihood/riskScoreOverride",
    });
  }
}

export const raidService = {
  async list(
    query: ListRaidQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<RaidItemDto>> {
    const conditions = [];
    if (query.projectId !== undefined) conditions.push({ projectId: query.projectId });
    if (query.type !== undefined) conditions.push({ type: query.type });
    if (query.status !== undefined) conditions.push({ status: query.status });
    if (query.severity !== undefined) conditions.push({ severity: query.severity });
    if (query.q !== undefined) {
      conditions.push({ OR: [{ title: { contains: query.q } }, { description: { contains: query.q } }] });
    }
    const page = await raidRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((item) => toRaidItemDto(item, ctx.timeZone)),
      meta: page.meta,
    };
  },

  async getById(id: string, ctx: ServiceContext = createServiceContext()): Promise<RaidItemDto> {
    const item = await raidRepository.findById(id, ctx);
    if (item === null) {
      throw AppError.notFound("RAID 记录不存在");
    }
    return toRaidItemDto(item, ctx.timeZone);
  },

  async create(
    input: CreateRaidInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<RaidItemDto> {
    assertScoringAllowed(input.type, input);
    if (input.projectId !== undefined) {
      const project = await ctx.prisma.project.findUnique({
        where: { id: input.projectId },
        select: { id: true, archivedAt: true },
      });
      if (project === null) throw AppError.notFound("项目不存在");
      if (project.archivedAt !== null) throw AppError.conflict("不能向已归档的项目添加 RAID");
    }

    const created = await raidRepository.create(input, ctx);
    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "RAID_CREATED",
        summary: created.title.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "RaidItem",
        entityId: created.id,
      },
    });
    return toRaidItemDto(created, ctx.timeZone);
  },

  async update(
    id: string,
    patch: UpdateRaidInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<RaidItemDto> {
    const current = await raidRepository.findById(id, ctx);
    if (current === null) throw AppError.notFound("RAID 记录不存在");
    assertScoringAllowed(current.type as RaidType, patch);
    const updated = await raidRepository.update(id, patch, ctx);
    return toRaidItemDto(updated, ctx.timeZone);
  },

  /** close 必须带 closureNote；写 status=CLOSED + closedAt + 两条审计。 */
  async close(
    id: string,
    input: { closureNote: string },
    ctx: ServiceContext = createServiceContext(),
  ): Promise<RaidItemDto> {
    const current = await raidRepository.findById(id, ctx);
    if (current === null) throw AppError.notFound("RAID 记录不存在");

    const closed = await raidRepository.close(id, input.closureNote, ctx.now, ctx);
    await ctx.recordAudit({
      action: "RAID_STATUS_CHANGED",
      entityType: "RaidItem",
      entityId: id,
      actor: ctx.actor,
      beforeJson: JSON.stringify({ status: current.status }),
      afterJson: JSON.stringify({ status: closed.status }),
    });
    await ctx.recordAudit({
      action: "RAID_CLOSED",
      entityType: "RaidItem",
      entityId: id,
      actor: ctx.actor,
      beforeJson: JSON.stringify({ closedAt: current.closedAt?.toISOString() ?? null }),
      afterJson: JSON.stringify({
        status: closed.status,
        closedAt: closed.closedAt?.toISOString() ?? null,
        closureNote: closed.closureNote,
      }),
    });
    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "RAID_CLOSED",
        summary: `${closed.title} 已关闭`.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: ctx.now,
        entityType: "RaidItem",
        entityId: id,
      },
    });

    return toRaidItemDto(closed, ctx.timeZone);
  },
};
