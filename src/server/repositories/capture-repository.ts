import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { pageOffset } from "@/lib/pagination";
import type {
  CaptureStatus,
  CreateCaptureInput,
} from "@/modules/capture/schemas";
import type { ServiceContext } from "@/server/services/context";

/** QuickCapture 数据访问层：显式列字段，原文逐字写入；建议只经 AI 流程写 suggestionJson。 */
export const CAPTURE_SELECT = {
  id: true,
  clientCaptureId: true,
  rawText: true,
  domain: true,
  entryType: true,
  occurredAt: true,
  status: true,
  source: true,
  projectId: true,
  confirmedAt: true,
  archivedAt: true,
  suggestionJson: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.QuickCaptureSelect;

const CAPTURE_DETAIL_SELECT = {
  ...CAPTURE_SELECT,
  derivedTasks: { select: { id: true } },
  derivedRaidItems: { select: { id: true } },
  derivedWorkLogs: { select: { id: true } },
} as const satisfies Prisma.QuickCaptureSelect;

/** PATCH 的服务层入参（clientCaptureId / occurredAt 不可改）。 */
export type CapturePatch = Partial<
  CreateCaptureInput & {
    status: CaptureStatus;
  }
>;

export const captureRepository = {
  async findPage(
    where: Prisma.QuickCaptureWhereInput,
    query: { page: number; pageSize: number },
    ctx: ServiceContext,
  ) {
    const [rows, total] = await ctx.prisma.$transaction([
      ctx.prisma.quickCapture.findMany({
        where,
        select: CAPTURE_SELECT,
        orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
        skip: pageOffset(query.page, query.pageSize),
        take: query.pageSize,
      }),
      ctx.prisma.quickCapture.count({ where }),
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
    return ctx.prisma.quickCapture.findUnique({
      where: { id },
      select: CAPTURE_DETAIL_SELECT,
    });
  },

  /** 幂等键查询：clientCaptureId 上有唯一索引。 */
  async findByClientCaptureId(clientCaptureId: string, ctx: ServiceContext) {
    return ctx.prisma.quickCapture.findUnique({
      where: { clientCaptureId },
      select: CAPTURE_SELECT,
    });
  },

  async create(input: CreateCaptureInput, ctx: ServiceContext) {
    return ctx.prisma.quickCapture.create({
      data: {
        clientCaptureId: input.clientCaptureId,
        rawText: input.rawText,
        domain: input.domain,
        occurredAt: input.occurredAt ?? ctx.now,
        source: input.source ?? "WEB",
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        ...(input.entryType === undefined ? {} : { entryType: input.entryType }),
      },
      select: CAPTURE_SELECT,
    });
  },

  async update(id: string, patch: CapturePatch, ctx: ServiceContext) {
    return ctx.prisma.quickCapture.update({
      where: { id },
      data: {
        ...(patch.rawText === undefined ? {} : { rawText: patch.rawText }),
        ...(patch.domain === undefined ? {} : { domain: patch.domain }),
        ...(patch.entryType === undefined ? {} : { entryType: patch.entryType }),
        ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
        ...(patch.status === "ARCHIVED" ? { archivedAt: ctx.now } : {}),
        ...(patch.status === "CONFIRMED" ? { confirmedAt: ctx.now } : {}),
        ...(patch.status === undefined ? {} : { status: patch.status }),
      },
      select: CAPTURE_SELECT,
    });
  },
};
