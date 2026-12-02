import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toProjectDetailDto, toProjectDto } from "@/modules/work/dto/project";
import type { ProjectDetailDto, ProjectDto } from "@/modules/work/dto/project";
import type { ProjectStatus } from "@/modules/work/enums";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  UpdateProjectInput,
} from "@/modules/work/schemas/project";
import { projectRepository } from "@/server/repositories/project-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * Project 服务（phase1-design.md §3.1）。
 *
 * 业务规则 + 审计在这里；Route Handler 只做 parse → service → ok。
 * 所有失败只抛 `AppError`，不抛裸 `Error`。
 */

export type ProjectQuery = ListProjectsQuery;
export type { CreateProjectInput, UpdateProjectInput, ProjectDto, ProjectDetailDto };

function auditSnapshot(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

export const projectService = {
  async list(query: ProjectQuery, ctx: ServiceContext = createServiceContext()): Promise<Paginated<ProjectDto>> {
    const page = await projectRepository.findPage(query, ctx);
    return {
      items: page.items.map((project) => toProjectDto(project, ctx.timeZone)),
      meta: page.meta,
    };
  },

  async getById(id: string, ctx: ServiceContext = createServiceContext()): Promise<ProjectDetailDto> {
    const source = await projectRepository.getDetailSource(id, ctx);
    if (source === null) {
      throw AppError.notFound("项目不存在");
    }
    return toProjectDetailDto(source, ctx.timeZone);
  },

  async create(input: CreateProjectInput, ctx: ServiceContext = createServiceContext()): Promise<ProjectDto> {
    if (input.code !== undefined) {
      const duplicate = await projectRepository.findByCode(input.code, ctx);
      if (duplicate !== null) {
        throw AppError.conflict("项目代号已存在", { field: "code" });
      }
    }

    const created = await projectRepository.create(input, ctx);
    return toProjectDto(created, ctx.timeZone);
  },

  async update(
    id: string,
    patch: UpdateProjectInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<ProjectDto> {
    const current = await projectRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("项目不存在");
    }

    if (patch.code !== undefined && patch.code !== current.code) {
      const duplicate = await projectRepository.findByCode(patch.code, ctx);
      if (duplicate !== null && duplicate.id !== id) {
        throw AppError.conflict("项目代号已存在", { field: "code" });
      }
    }

    const nextStatus: ProjectStatus | undefined = patch.status;
    const statusChanged = nextStatus !== undefined && nextStatus !== current.status;
    const archiveRequested = nextStatus === "ARCHIVED" && current.archivedAt === null;

    // PATCH 也允许写 ARCHIVED，但必须同步写 archivedAt，保持"状态与归档时刻一致"的不变量。
    const effectivePatch: UpdateProjectInput = archiveRequested
      ? { ...patch, status: "ARCHIVED" }
      : patch;
    const updated = await projectRepository.update(
      id,
      effectivePatch,
      ctx,
      archiveRequested ? ctx.now : undefined,
    );

    if (statusChanged) {
      await ctx.recordAudit({
        action: "PROJECT_STATUS_CHANGED",
        entityType: "Project",
        entityId: id,
        actor: ctx.actor,
        beforeJson: auditSnapshot({ status: current.status }),
        afterJson: auditSnapshot({ status: effectivePatch.status }),
      });
    }
    if (archiveRequested) {
      await ctx.recordAudit({
        action: "PROJECT_ARCHIVED",
        entityType: "Project",
        entityId: id,
        actor: ctx.actor,
        beforeJson: auditSnapshot({ archivedAt: null }),
        afterJson: auditSnapshot({ archivedAt: ctx.now.toISOString() }),
      });
    }

    return toProjectDto(updated, ctx.timeZone);
  },

  /**
   * 归档（不级联、不删除子实体）。
   * 重复归档幂等：已归档时原样返回，不重复写审计。
   */
  async archive(id: string, ctx: ServiceContext = createServiceContext()): Promise<ProjectDto> {
    const current = await projectRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("项目不存在");
    }
    if (current.archivedAt !== null) {
      return toProjectDto(current, ctx.timeZone);
    }

    const archived = await projectRepository.archive(id, ctx.now, ctx);
    await ctx.recordAudit({
      action: "PROJECT_ARCHIVED",
      entityType: "Project",
      entityId: id,
      actor: ctx.actor,
      beforeJson: auditSnapshot({ archivedAt: null }),
      afterJson: auditSnapshot({ archivedAt: archived.archivedAt?.toISOString() ?? null }),
    });

    return toProjectDto(archived, ctx.timeZone);
  },
};
