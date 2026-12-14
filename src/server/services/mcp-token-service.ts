import "server-only";
import type { McpApiToken } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import { serverEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  MCP_TOKEN_STATUSES,
  type CreateMcpTokenInput,
  type McpTokenCreatedDto,
  type McpTokenListDto,
  type McpTokenStatus,
} from "@/modules/mcp/schemas";
import { parseScopesJson, type McpScope } from "@/modules/mcp/scopes";
import {
  generateMcpToken,
  hashMcpToken,
  isPlausibleMcpToken,
  tokenPrefixOf,
} from "@/modules/mcp/token";
import { mcpError, type McpError } from "@/modules/mcp/error-codes";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * MCP Token 服务（Phase B）。
 *
 * 生命周期与安全约定（PRD §9）：
 * - 明文只在 `create` 的返回值中出现一次，数据库只存 HMAC-SHA256 摘要；
 * - 撤销是软撤销（`revokedAt` 置位），审计轨迹保留；
 * - `authenticate` 是协议端点（Phase C）的入口：明文进、principal 出，
 *   错误用结构化 `McpError`（区分过期 / 撤销 / 无效），**不抛**业务异常，
 *   由调用方决定如何映射 HTTP / JSON-RPC 响应；
 * - 所有方法收 `ServiceContext`（可注入 prisma / now），与既有服务一致。
 */

/** authenticate 成功时返回的请求主体。 */
export type McpPrincipal = {
  tokenId: string;
  name: string;
  scopes: McpScope[];
};

export type McpAuthenticateResult =
  | { ok: true; principal: McpPrincipal }
  | { ok: false; error: McpError };

/** 列表排序：未撤销在前，其余按创建时间倒序。 */
const LIST_ORDER = [{ revokedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }] as const;

/** 由行数据派生状态：撤销 > 过期 > 有效。 */
function deriveStatus(row: McpApiToken, now: Date): McpTokenStatus {
  if (row.revokedAt !== null) {
    return "revoked";
  }
  if (row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return "active";
}

function toListDto(row: McpApiToken, now: Date): McpTokenListDto {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: parseScopesJson(row.scopesJson) ?? [],
    createdAtIso: row.createdAt.toISOString(),
    lastUsedAtIso: row.lastUsedAt === null ? null : row.lastUsedAt.toISOString(),
    expiresAtIso: row.expiresAt === null ? null : row.expiresAt.toISOString(),
    status: deriveStatus(row, now),
  };
}

export const mcpTokenService = {
  /**
   * 创建 Token。返回值里的 `secret` 是完整明文**唯一一次**出现，
   * 调用方（Route Handler）应把它一次性交给客户端，不得落日志。
   */
  async create(
    input: CreateMcpTokenInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<McpTokenCreatedDto> {
    if (input.expiresAt !== undefined && input.expiresAt.getTime() <= ctx.now.getTime()) {
      throw AppError.validation("过期时间必须晚于当前时间", {
        fieldErrors: { expiresAt: ["过期时间必须晚于当前时间"] },
      });
    }

    const secret = generateMcpToken();
    const created = await ctx.prisma.mcpApiToken.create({
      data: {
        name: input.name,
        tokenPrefix: tokenPrefixOf(secret),
        tokenHash: hashMcpToken(secret, serverEnv.AUTH_SECRET),
        scopesJson: JSON.stringify(input.scopes),
        ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
      },
    });

    return {
      token: toListDto(created, ctx.now),
      secret,
    };
  },

  /** 列表（无明文、无 hash）。 */
  async list(ctx: ServiceContext = createServiceContext()): Promise<McpTokenListDto[]> {
    const rows = await ctx.prisma.mcpApiToken.findMany({
      orderBy: [...LIST_ORDER],
    });
    return rows.map((row) => toListDto(row, ctx.now));
  },

  /**
   * 软撤销：`revokedAt` 置位，下一次 `authenticate` 立即失败。
   * 不存在或已撤销 → 404 / 409（与既有服务的行为一致）。
   */
  async revoke(id: string, ctx: ServiceContext = createServiceContext()): Promise<McpTokenListDto> {
    const existing = await ctx.prisma.mcpApiToken.findUnique({ where: { id } });
    if (existing === null) {
      throw AppError.notFound("Token 不存在");
    }
    if (existing.revokedAt !== null) {
      throw AppError.conflict("Token 已撤销");
    }

    const updated = await ctx.prisma.mcpApiToken.update({
      where: { id },
      data: { revokedAt: ctx.now },
    });
    return toListDto(updated, ctx.now);
  },

  /**
   * 验证 Bearer Token（MCP 协议端点用）。
   *
   * - 明文形态不合法 / 查无此 hash → `UNAUTHENTICATED`；
   * - 已撤销 → `TOKEN_REVOKED`；已过期 → `TOKEN_EXPIRED`；
   * - scopesJson 损坏按 `UNAUTHENTICATED` 处理并记 warning（不可信持久层）；
   * - 成功时更新 `lastUsedAt`（尽力而为，失败不影响结果）并返回 principal。
   *
   * 不抛异常：错误走结构化返回，调用方映射到 HTTP / JSON-RPC。
   */
  async authenticate(
    bearer: string,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<McpAuthenticateResult> {
    if (!isPlausibleMcpToken(bearer)) {
      return { ok: false, error: mcpError("UNAUTHENTICATED") };
    }

    const tokenHash = hashMcpToken(bearer, serverEnv.AUTH_SECRET);
    const row = await ctx.prisma.mcpApiToken.findUnique({ where: { tokenHash } });
    if (row === null) {
      return { ok: false, error: mcpError("UNAUTHENTICATED") };
    }

    if (row.revokedAt !== null) {
      return { ok: false, error: mcpError("TOKEN_REVOKED") };
    }
    if (row.expiresAt !== null && row.expiresAt.getTime() <= ctx.now.getTime()) {
      return { ok: false, error: mcpError("TOKEN_EXPIRED") };
    }

    const scopes = parseScopesJson(row.scopesJson);
    if (scopes === null || scopes.length === 0) {
      logger.warn("MCP Token scopesJson 非法，拒绝认证", { tokenId: row.id });
      return { ok: false, error: mcpError("UNAUTHENTICATED") };
    }

    // lastUsedAt 尽力更新：审计类写入失败不应让合法请求失败。
    try {
      await ctx.prisma.mcpApiToken.update({
        where: { id: row.id },
        data: { lastUsedAt: ctx.now },
      });
    } catch (error) {
      logger.error("MCP Token lastUsedAt 更新失败", error, { tokenId: row.id });
    }

    return {
      ok: true,
      principal: { tokenId: row.id, name: row.name, scopes },
    };
  },
};

export { MCP_TOKEN_STATUSES };
