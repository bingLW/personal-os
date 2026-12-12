import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  auditService,
  type AuditActor,
  type AuditEventInput,
} from "@/server/audit/audit-service";
import { prisma } from "@/server/db/client";

/** 审计写入器签名：服务层只依赖这个函数，不直接碰 `AuditEvent` 表。 */
export type AuditRecorder = (event: AuditEventInput) => Promise<void>;

/**
 * 服务层执行上下文。
 *
 * 存在理由：
 * 1. **时区**——DTO 的 `xxxLocalDate` 必须由 owner 时区算出（phase1-design.md §5.2）；
 * 2. **可注入的 Prisma**——集成测试用临时库，不连真实开发库；
 * 3. **可注入的时钟与审计写入器**——让"重开清空 completedAt"这类时间敏感行为可断言。
 *
 * 所有 service 方法都接受可选的第二个参数 `ctx`，默认走生产单例。
 * 这让 §3.1 定死的方法签名保持不变（多一个可选参数不是破坏性变更）。
 */
export type ServiceContext = {
  prisma: PrismaClient;
  timeZone: string;
  actor: AuditActor;
  /** 本次调用的"现在"，一次上下文内保持固定，避免同一事务里出现两个时间。 */
  now: Date;
  recordAudit: AuditRecorder;
};

/** 生产默认上下文。 */
export function createServiceContext(overrides: Partial<ServiceContext> = {}): ServiceContext {
  const client = overrides.prisma ?? prisma;
  return {
    prisma: client,
    timeZone: overrides.timeZone ?? "UTC",
    actor: overrides.actor ?? "OWNER",
    now: overrides.now ?? new Date(),
    // 审计必须落在同一库上；注入临时库时不能写回生产单例。
    recordAudit: overrides.recordAudit ?? ((event) => auditService.record(event, client)),
  };
}

/**
 * 从已认证的 owner 构造上下文。
 *
 * 只接收 `timeZone` 而不是整个 `AuthenticatedOwner`，避免
 * `handler.ts → guard.ts → service → context.ts → handler.ts` 的循环依赖。
 */
export function createOwnerContext(timeZone: string): ServiceContext {
  return createServiceContext({ timeZone, actor: "OWNER" });
}
