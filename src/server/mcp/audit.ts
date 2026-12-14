import "server-only";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { logger } from "@/lib/logger";

/**
 * MCP 工具调用审计写入（Phase C）。
 *
 * 约定（PRD §9.2 / §11）：
 * - 只记录 Token ID、Client Name（**非可信**元数据，来自请求头）、工具名、
 *   状态、错误码、耗时、结果条数、requestId——**不含** Token 原文、完整正文、
 *   完整查询参数；
 * - 写入失败**不阻断**业务响应（尽力而为），但失败本身要进应用日志；
 * - 认证失败 / 拒绝路径的 `denied` 审计由调用方负责落（本模块只是写入器）。
 */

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
  }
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
