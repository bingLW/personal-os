import "server-only";
import type { Prisma, RaidItem } from "@/generated/prisma/client";
import { pageOffset, type Paginated } from "@/lib/pagination";
import type { CreateRaidInput, UpdateRaidInput } from "@/modules/work/schemas/raid";
import type { ServiceContext } from "@/server/services/context";

/** RAID 数据访问层：显式白名单 select，无规则。 */
const RAID_SELECT = {
  id: true,
  projectId: true,
  type: true,
  title: true,
  description: true,
  severity: true,
  likelihood: true,
  riskScoreOverride: true,
  ownerLabel: true,
  status: true,
  identifiedAt: true,
  targetResolutionAt: true,
  mitigation: true,
  closureNote: true,
  closedAt: true,
  relatedTaskId: true,
  relatedMilestoneId: true,
  sourceCaptureId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.RaidItemSelect;

export const raidRepository = {
  async findPage(
    where: Prisma.RaidItemWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ): Promise<Paginated<RaidItem>> {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.raidItem.findMany({
        where,
        select: RAID_SELECT,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.raidItem.count({ where }),
    ]);
    return {
      items: rows,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  },

  async findById(id: string, ctx: ServiceContext) {
    return ctx.prisma.raidItem.findUnique({ where: { id }, select: RAID_SELECT });
  },

  async create(input: CreateRaidInput, ctx: ServiceContext) {
    return ctx.prisma.raidItem.create({
      data: {
        type: input.type,
        title: input.title,
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.severity === undefined ? {} : { severity: input.severity }),
        ...(input.likelihood === undefined ? {} : { likelihood: input.likelihood }),
        ...(input.riskScoreOverride === undefined ? {} : { riskScoreOverride: input.riskScoreOverride }),
        ...(input.ownerLabel === undefined ? {} : { ownerLabel: input.ownerLabel }),
        ...(input.identifiedAt === undefined ? {} : { identifiedAt: input.identifiedAt }),
        ...(input.targetResolutionAt === undefined ? {} : { targetResolutionAt: input.targetResolutionAt }),
        ...(input.mitigation === undefined ? {} : { mitigation: input.mitigation }),
        ...(input.relatedTaskId === undefined ? {} : { relatedTaskId: input.relatedTaskId }),
        ...(input.relatedMilestoneId === undefined ? {} : { relatedMilestoneId: input.relatedMilestoneId }),
      },
      select: RAID_SELECT,
    });
  },

  async update(id: string, patch: UpdateRaidInput, ctx: ServiceContext) {
    return ctx.prisma.raidItem.update({
      where: { id },
      data: {
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.description === undefined ? {} : { description: patch.description }),
        ...(patch.severity === undefined ? {} : { severity: patch.severity }),
        ...(patch.likelihood === undefined ? {} : { likelihood: patch.likelihood }),
        ...(patch.riskScoreOverride === undefined ? {} : { riskScoreOverride: patch.riskScoreOverride }),
        ...(patch.ownerLabel === undefined ? {} : { ownerLabel: patch.ownerLabel }),
        ...(patch.identifiedAt === undefined ? {} : { identifiedAt: patch.identifiedAt }),
        ...(patch.targetResolutionAt === undefined ? {} : { targetResolutionAt: patch.targetResolutionAt }),
        ...(patch.mitigation === undefined ? {} : { mitigation: patch.mitigation }),
      },
      select: RAID_SELECT,
    });
  },

  async close(id: string, closureNote: string, closedAt: Date, ctx: ServiceContext) {
    return ctx.prisma.raidItem.update({
      where: { id },
      data: { status: "CLOSED", closureNote, closedAt },
      select: RAID_SELECT,
    });
  },
};
