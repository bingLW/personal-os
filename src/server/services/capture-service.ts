import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import {
  toCaptureDetailDto,
  toQuickCaptureDto,
  type CaptureDetailDto,
  type QuickCaptureDto,
} from "@/modules/capture/dto";
import {
  canReuseExisting,
  isUniqueConstraintError,
} from "@/modules/capture/rules/idempotency";
import type {
  CreateCaptureInput,
  ListCapturesQuery,
} from "@/modules/capture/schemas";
import {
  captureRepository,
  type CapturePatch,
} from "@/server/repositories/capture-repository";
import { createServiceContext, type ServiceContext } from "./context";

/** QuickCapture 服务（phase1-design.md §3.6）。只抛 AppError，唯一冲突用现有 CONFLICT。 */
export type {
  CaptureDetailDto,
  CreateCaptureInput,
  ListCapturesQuery,
  QuickCaptureDto,
};
export type CaptureQuery = ListCapturesQuery;

export const captureService = {
  /**
   * 幂等创建：同一 clientCaptureId 只落一行。
   * 并发下由数据库唯一索引兜底，捕获 P2002 后回查原记录；其它错误原样抛出。
   */
  async create(
    input: CreateCaptureInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<{ capture: QuickCaptureDto; created: boolean }> {
    const existing = await captureRepository.findByClientCaptureId(input.clientCaptureId, ctx);
    if (canReuseExisting(existing)) {
      return { capture: toQuickCaptureDto(existing, ctx.timeZone), created: false };
    }

    try {
      const created = await captureRepository.create(input, ctx);
      return { capture: toQuickCaptureDto(created, ctx.timeZone), created: true };
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      // 两张并发请求都通过了预查询：唯一索引让其中一个失败，回查它拿原记录。
      const raced = await captureRepository.findByClientCaptureId(input.clientCaptureId, ctx);
      if (!canReuseExisting(raced)) {
        throw AppError.conflict("快速记录提交冲突，请重试");
      }
      return { capture: toQuickCaptureDto(raced, ctx.timeZone), created: false };
    }
  },

  /** 列表：domain / status / q 筛选 + 分页；q 只搜 rawText（SQLite 英文大小写敏感）。 */
  async list(
    query: CaptureQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<QuickCaptureDto>> {
    const conditions: Prisma.QuickCaptureWhereInput[] = [];
    if (query.domain !== undefined) {
      conditions.push({ domain: query.domain });
    }
    if (query.status !== undefined) {
      conditions.push({ status: query.status });
    }
    if (query.q !== undefined) {
      conditions.push({ rawText: { contains: query.q } });
    }
    const page = await captureRepository.findPage({ AND: conditions }, query, ctx);
    return {
      items: page.items.map((capture) => toQuickCaptureDto(capture, ctx.timeZone)),
      meta: page.meta,
    };
  },

  /** 详情含已转换目标引用；T22 转换前 convertedTargets 为空。 */
  async getById(
    id: string,
    timeZone: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<CaptureDetailDto> {
    const capture = await captureRepository.findById(id, ctx);
    if (capture === null) {
      throw AppError.notFound("快速记录不存在");
    }
    return toCaptureDetailDto(capture, timeZone);
  },

  /** 编辑 / 归档；clientCaptureId 与 occurredAt 不可改，原文按传入值逐字写入。 */
  async update(
    id: string,
    patch: CapturePatch,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<QuickCaptureDto> {
    const current = await captureRepository.findById(id, ctx);
    if (current === null) {
      throw AppError.notFound("快速记录不存在");
    }
    const updated = await captureRepository.update(id, patch, ctx);
    return toQuickCaptureDto(updated, ctx.timeZone);
  },
};
