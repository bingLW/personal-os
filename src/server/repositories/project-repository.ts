import "server-only";
import type { Prisma, Project } from "@/generated/prisma/client";
import type { Paginated } from "@/lib/pagination";
import { pageOffset } from "@/lib/pagination";
import type { ProjectDetailSource } from "@/modules/work/dto/project";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  UpdateProjectInput,
} from "@/modules/work/schemas/project";
import type { ServiceContext } from "@/server/services/context";

/**
 * Project 数据访问层（phase1-design.md §1.2）。
 *
 * 只做 Prisma 查询 + 显式白名单 select，**不含业务规则**：
 * 重名判断、审计、归档语义都在 `project-service.ts`。
 */

/** 显式列举字段（禁止 `select *` 式展开）。 */
const PROJECT_SELECT = {
  id: true,
  code: true,
  name: true,
  clientName: true,
  description: true,
  phase: true,
  status: true,
  plannedStartAt: true,
  plannedEndAt: true,
  actualStartAt: true,
  actualEndAt: true,
  healthNote: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ProjectSelect;

const TASK_SELECT = {
  id: true,
  title: true,
  status: true,
  dueAt: true,
} as const satisfies Prisma.TaskSelect;

const MILESTONE_SELECT = {
  id: true,
  name: true,
  status: true,
  plannedAt: true,
  forecastAt: true,
  completedAt: true,
} as const satisfies Prisma.MilestoneSelect;

const RAID_SELECT = {
  id: true,
  type: true,
  title: true,
  status: true,
  severity: true,
  riskScoreOverride: true,
} as const satisfies Prisma.RaidItemSelect;

const WORK_LOG_SELECT = {
  id: true,
  content: true,
  occurredAt: true,
  category: true,
} as const satisfies Prisma.WorkLogSelect;

const RECENT_LIMIT = 5;

/** 把列表 query 翻译成 Prisma where；不在这里做任何业务判断。 */
export function buildProjectWhere(query: ListProjectsQuery): Prisma.ProjectWhereInput {
  const and: Prisma.ProjectWhereInput[] = [];

  if (query.status !== undefined) {
    and.push({ status: query.status });
  }
  if (query.phase !== undefined) {
    and.push({ phase: query.phase });
  }
  if (query.clientName !== undefined) {
    and.push({ clientName: { contains: query.clientName } });
  }
  if (query.q !== undefined) {
    and.push({
      OR: [
        { name: { contains: query.q } },
        { code: { contains: query.q } },
        { clientName: { contains: query.q } },
      ],
    });
  }
  if (!query.includeArchived) {
    and.push({ archivedAt: null });
  }

  return and.length === 0 ? {} : { AND: and };
}

export const projectRepository = {
  /** `count` 与 `findMany` 同处一个事务，保证分页 total 与列表是同一次快照。 */
  async findPage(
    query: ListProjectsQuery,
    ctx: ServiceContext,
  ): Promise<Paginated<Project>> {
    const where = buildProjectWhere(query);
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.project.findMany({
        where,
        select: PROJECT_SELECT,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.project.count({ where }),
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
    return ctx.prisma.project.findUnique({
      where: { id },
      select: PROJECT_SELECT,
    });
  },

  async findByCode(code: string, ctx: ServiceContext) {
    return ctx.prisma.project.findUnique({
      where: { code },
      select: PROJECT_SELECT,
    });
  },

  async create(input: CreateProjectInput, ctx: ServiceContext) {
    return ctx.prisma.project.create({
      data: {
        name: input.name,
        ...(input.code === undefined ? {} : { code: input.code }),
        ...(input.clientName === undefined ? {} : { clientName: input.clientName }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.phase === undefined ? {} : { phase: input.phase }),
        ...(input.status === undefined ? {} : { status: input.status }),
        ...(input.plannedStartAt === undefined ? {} : { plannedStartAt: input.plannedStartAt }),
        ...(input.plannedEndAt === undefined ? {} : { plannedEndAt: input.plannedEndAt }),
      },
      select: PROJECT_SELECT,
    });
  },

  /** `archivedAt` 由服务层在 PATCH `status=ARCHIVED` 时一并传入，保证单次写入。 */
  async update(id: string, patch: UpdateProjectInput, ctx: ServiceContext, archivedAt?: Date) {
    return ctx.prisma.project.update({
      where: { id },
      data: {
        ...(archivedAt === undefined ? {} : { archivedAt }),
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.code === undefined ? {} : { code: patch.code }),
        ...(patch.clientName === undefined ? {} : { clientName: patch.clientName }),
        ...(patch.description === undefined ? {} : { description: patch.description }),
        ...(patch.phase === undefined ? {} : { phase: patch.phase }),
        ...(patch.status === undefined ? {} : { status: patch.status }),
        ...(patch.plannedStartAt === undefined ? {} : { plannedStartAt: patch.plannedStartAt }),
        ...(patch.plannedEndAt === undefined ? {} : { plannedEndAt: patch.plannedEndAt }),
      },
      select: PROJECT_SELECT,
    });
  },

  /** 归档只改这两列；子实体由数据库外键保持原样（不级联）。 */
  async archive(id: string, archivedAt: Date, ctx: ServiceContext) {
    return ctx.prisma.project.update({
      where: { id },
      data: { status: "ARCHIVED", archivedAt },
      select: PROJECT_SELECT,
    });
  },

  /** 详情：1 个项目 + 4 个计数 + 4 个最近列表，一次事务取快照。 */
  async getDetailSource(id: string, ctx: ServiceContext): Promise<ProjectDetailSource | null> {
    const result = await ctx.prisma.$transaction([
      ctx.prisma.project.findUnique({ where: { id }, select: PROJECT_SELECT }),
      ctx.prisma.task.count({ where: { projectId: id } }),
      ctx.prisma.milestone.count({ where: { projectId: id } }),
      ctx.prisma.raidItem.count({ where: { projectId: id } }),
      ctx.prisma.workLog.count({ where: { projectId: id } }),
      ctx.prisma.task.findMany({
        where: { projectId: id },
        select: TASK_SELECT,
        orderBy: { updatedAt: "desc" },
        take: RECENT_LIMIT,
      }),
      ctx.prisma.milestone.findMany({
        where: { projectId: id },
        select: MILESTONE_SELECT,
        orderBy: { updatedAt: "desc" },
        take: RECENT_LIMIT,
      }),
      ctx.prisma.raidItem.findMany({
        where: { projectId: id },
        select: RAID_SELECT,
        orderBy: { updatedAt: "desc" },
        take: RECENT_LIMIT,
      }),
      ctx.prisma.workLog.findMany({
        where: { projectId: id },
        select: WORK_LOG_SELECT,
        orderBy: { updatedAt: "desc" },
        take: RECENT_LIMIT,
      }),
    ]);

    const [project, tasks, milestones, raidItems, workLogs, recentTasks, recentMilestones, recentRaidItems, recentWorkLogs] =
      result;

    if (project === null) {
      return null;
    }

    return {
      project,
      counts: {
        tasks,
        milestones,
        raidItems,
        workLogs,
      },
      recentTasks,
      recentMilestones,
      recentRaidItems,
      recentWorkLogs,
    };
  },
};

/** 供服务层复用的行类型（与 `PROJECT_SELECT` 一一对应）。 */
export type ProjectRow = Project;
