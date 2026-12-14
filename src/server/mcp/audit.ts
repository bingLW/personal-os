import "server-only";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/lib/logger";
import { serverEnv } from "@/lib/env";

/**
 * MCP 工具调用审计写入（Phase C；Phase F 加保留期清理）。
 *
 * 约定（PRD §9.2 / §11）：
 * - 只记录 Token ID、Client Name（**非可信**元数据，来自请求头）、工具名、
 *   状态、错误码、耗时、结果条数、requestId——**不含** Token 原文、完整正文、
 *   完整查询参数；
 * - 写入失败**不阻断**业务响应（尽力而为），但失败本身要进应用日志；
 * - 认证失败 / 拒绝路径的 `denied` 审计由调用方负责落（本模块只是写入器）；
 * - 保留期清理（Phase F）：**不起后台定时器**（与 Next 生命周期冲突），
 *   在写入时概率触发（约 1%）分批删除超期行（每批 ≤500，`mcp_audit_log`
 *   无 FK 无级联，删除安全）；清理失败只记日志。
 */

/** 概率触发阈值：约每 100 次写入触发一次清理。 */
const CLEANUP_PROBABILITY = 0.01;
/** 每批删除上限。 */
const CLEANUP_BATCH_LIMIT = 500;

export type McpAuditEntry = {
  tokenId: string | null;
  clientName: string | null;
  toolName: string;
  status: "success" | "error" | "denied";
  errorCode?: string;
  durationMs: number;
  resultCount?: number;
  requestId?: string;
};

export function newMcpRequestId(): string {
  return randomUUID();
}

/**
 * 写一条审计。**永不抛出**：失败只记日志（审计是旁路，不能让工具响应 500）。
 */
export async function writeMcpAudit(
  entry: McpAuditEntry,
  prisma: PrismaClient,
): Promise<void> {
  try {
    await prisma.mcpAuditLog.create({
      data: {
        tokenId: entry.tokenId,
        clientName: entry.clientName === null ? null : entry.clientName.slice(0, 120),
        toolName: entry.toolName,
        status: entry.status,
        errorCode: entry.errorCode ?? null,
        durationMs: Math.max(0, Math.floor(entry.durationMs)),
        resultCount: entry.resultCount ?? null,
        requestId: entry.requestId ?? null,
      },
    });
  } catch (error) {
    logger.error("MCP 审计写入失败", error, { toolName: entry.toolName });
    return;
  }
  maybeCleanup(prisma);
}

/** 概率触发超期清理（1%）。 */
function maybeCleanup(prisma: PrismaClient): void {
  if (Math.random() >= CLEANUP_PROBABILITY) {
    return;
  }
  void cleanupExpiredAuditLogs(prisma).catch((error) => {
    logger.warn("MCP 审计保留期清理失败", { errorName: String(error) });
  });
}

/** 分批删除 `createdAt < now - retention` 的行（每批 ≤500）。导出供测试。 */
export async function cleanupExpiredAuditLogs(
  prisma: PrismaClient,
  retentionDays: number = serverEnv.MCP_AUDIT_RETENTION_DAYS,
  batchLimit: number = CLEANUP_BATCH_LIMIT,
): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  // SQLite：先选 id 再按 id 删（等效 DELETE ... LIMIT，避免全表锁）
  const expired = await prisma.mcpAuditLog.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    take: batchLimit,
  });
  if (expired.length === 0) {
    return 0;
  }
  const result = await prisma.mcpAuditLog.deleteMany({
    where: { id: { in: expired.map((row) => row.id) } },
  });
  return result.count;
}

/** 从请求头提取非可信 Client Name：优先 `MCP-Client-Info`，回落 User-Agent。 */
export function extractMcpClientName(request: Request): string | null {
  const info = request.headers.get("mcp-client-info");
  if (info !== null && info.trim() !== "") {
    return info.trim();
  }
  const ua = request.headers.get("user-agent");
  if (ua !== null && ua.trim() !== "") {
    return ua.trim();
  }
  return null;
}
