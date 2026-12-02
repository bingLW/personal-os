import "server-only";
import { AppError } from "@/lib/errors/app-error";
import { localDayRange } from "@/lib/dates";
import type { Paginated } from "@/lib/pagination";
import { toWorkLogDto, type WorkLogDto } from "@/modules/work/dto/work-log";
import type {
  CreateWorkLogInput,
  ListWorkLogsQuery,
  UpdateWorkLogInput,
} from "@/modules/work/schemas/work-log";
import { workLogRepository } from "@/server/repositories/work-log-repository";
import { createServiceContext, type ServiceContext } from "./context";

/** WorkLog 服务（phase1-design.md §3.5）：按 owner 时区的本地日期区间查询。 */

export type { CreateWorkLogInput, UpdateWorkLogInput, ListWorkLogsQuery, WorkLogDto };

const ACTIVITY_SUMMARY_LIMIT = 200;

export const workLogService = {
  async list(
    query: ListWorkLogsQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<WorkLogDto>> {
    const conditions = [];
    if (query.projectId !== undefined) conditions.push({ projectId: query.projectId });
    if (query.category !== undefined) conditions.push({ category: query.category });
    if (query.q !== undefined) {
      conditions.push({
        OR: [{ content: { contains: query.q } }, { outcome: { contains: query.q } }],
      });
    }

    // 日期筛选一律走 localDayRange（半开区间），DST 日自然得到 23h / 25h。
    if (query.fromLocalDate !== undefined || query.toLocalDate !== undefined) {
      const range: { occurredAt?: { gte?: Date; lt?: Date } } = {};
      if (query.fromLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          gte: localDayRange(query.fromLocalDate, ctx.timeZone).startUtc,
        };
      }
      if (query.toLocalDate !== undefined) {
        range.occurredAt = {
          ...range.occurredAt,
          lt: localDayRange(query.toLocalDate, ctx.timeZone).endUtcExclusive,
        };
      }
      conditions.push(range);
    }

    const page = await workLogRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((log) => toWorkLogDto(log, ctx.timeZone)),
      meta: page.meta,
    };
  },

  async getById(id: string, ctx: ServiceContext = createServiceContext()): Promise<WorkLogDto> {
    const log = await workLogRepository.findById(id, ctx);
    if (log === null) throw AppError.notFound("工作日志不存在");
    return toWorkLogDto(log, ctx.timeZone);
  },

  async create(
    input: CreateWorkLogInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkLogDto> {
    if (input.projectId !== undefined) {
      const project = await ctx.prisma.project.findUnique({
        where: { id: input.projectId },
        select: { id: true, archivedAt: true },
      });
      if (project === null) throw AppError.notFound("项目不存在");
      if (project.archivedAt !== null) throw AppError.conflict("不能向已归档的项目添加工作日志");
    }

    const created = await workLogRepository.create(input, ctx);
    await ctx.prisma.activityEvent.create({
      data: {
        domain: "WORK",
        eventType: "WORKLOG_CREATED",
        summary: created.content.slice(0, ACTIVITY_SUMMARY_LIMIT),
        occurredAt: created.occurredAt,
        entityType: "WorkLog",
        entityId: created.id,
      },
    });
    return toWorkLogDto(created, ctx.timeZone);
  },

  /**
   * 编辑正文与元数据；`sourceCaptureId` 不在 update schema 里，
   * 来源 Capture 的 rawText 原文因此永远不会被日志编辑覆盖。
   */
  async update(
    id: string,
    patch: UpdateWorkLogInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<WorkLogDto> {
    const current = await workLogRepository.findById(id, ctx);
    if (current === null) throw AppError.notFound("工作日志不存在");
    if (patch.projectId !== undefined && patch.projectId !== current.projectId) {
      const project = await ctx.prisma.project.findUnique({
        where: { id: patch.projectId },
        select: { id: true, archivedAt: true },
      });
      if (project === null) throw AppError.notFound("项目不存在");
      if (project.archivedAt !== null) throw AppError.conflict("不能把工作日志移到已归档项目");
    }

    const updated = await workLogRepository.update(id, patch, ctx);
    // sourceCaptureId 是只读字段：更新前后必须一致，原文仍可从来源 Capture 追溯。
    if (updated.sourceCaptureId !== current.sourceCaptureId) {
      throw AppError.internal("工作日志来源字段被意外修改");
    }
    return toWorkLogDto(updated, ctx.timeZone);
  },
};
