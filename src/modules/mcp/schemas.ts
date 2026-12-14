import { z } from "zod";
import { scopeListSchema } from "./scopes";

/**
 * MCP Token 管理的入参 / 出参 schema（Phase B）。
 *
 * - `strict()` 拒绝未知字段，与仓库其余 schema 风格一致；
 * - 过期时间必须是未来时刻（校验由 schema 保证格式，"必须晚于现在"由服务层判断）；
 * - 列表 DTO **不含** tokenHash / 完整 Token，只有展示前缀。
 */

const isoFutureDate = z
  .string()
  .min(1, "过期时间不能为空")
  .refine((value) => !Number.isNaN(Date.parse(value)), "不是有效的时间")
  .transform((value) => new Date(value));

/** `POST /api/settings/mcp-tokens` 请求体。 */
export const createMcpTokenInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "名称不能为空")
      .max(50, "名称最长 50 字符"),
    scopes: scopeListSchema,
    expiresAt: isoFutureDate.optional(),
  })
  .strict();

export type CreateMcpTokenInput = z.infer<typeof createMcpTokenInputSchema>;

/** 创建成功的响应体：一次性明文 + 列表 DTO。 */
export type McpTokenCreatedDto = {
  token: McpTokenListDto;
  /** 完整明文，仅本响应出现一次。 */
  secret: string;
};

/** Token 状态派生：撤销 > 过期 > 有效。 */
export const MCP_TOKEN_STATUSES = ["active", "expired", "revoked"] as const;
export type McpTokenStatus = (typeof MCP_TOKEN_STATUSES)[number];

export const MCP_TOKEN_STATUS_LABELS: Record<McpTokenStatus, string> = {
  active: "有效",
  expired: "已过期",
  revoked: "已撤销",
};

/** 列表 DTO（无敏感字段）。日期一律 ISO 字符串。 */
export type McpTokenListDto = {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  createdAtIso: string;
  lastUsedAtIso: string | null;
  expiresAtIso: string | null;
  status: McpTokenStatus;
};

/** `GET /api/settings/mcp-tokens` 响应体。 */
export const mcpTokenListResponseSchema = z.object({
  tokens: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      tokenPrefix: z.string(),
      scopes: z.array(z.string()),
      createdAtIso: z.string(),
      lastUsedAtIso: z.string().nullable(),
      expiresAtIso: z.string().nullable(),
      status: z.enum(MCP_TOKEN_STATUSES),
    }),
  ),
});

/** 路径参数。 */
export const mcpTokenIdParamSchema = z
  .object({ id: z.string().min(1, "id 不能为空") })
  .strict();
