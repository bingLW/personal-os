import type { z } from "zod";
import type { McpScope } from "@/modules/mcp/scopes";
import type { McpToolContext } from "./shared";

/**
 * MCP 工具定义契约（Phase D）。
 *
 * 一工具一文件：每文件导出 `McpToolDefinition`，`server-factory.ts` 收集注册。
 * - `requiredScopes`：执行前校验（列表过滤之外的第二道安全边界）；
 * - `inputSchema`：Zod object（strict）——**工具内部**执行 Zod 校验；
 * - `inputShape`：ZodRawShape（`inputSchema.shape`）——传给 SDK `registerTool` 的
 *   `inputSchema`。SDK 会用它过滤参数：**不声明的字段会被剥离**（实测），
 *   因此二者必须同源（shape 取自同一 schema，防漂移）；
 * - `handler`：返回 structuredContent 对象（SDK 自动补文本 content，D11 裁定）；
 *   抛 `McpToolError` → 由注册层映射 JSON-RPC tool error + denied 审计。
 */

export type McpToolResult = {
  /** 结构化结果（进入 structuredContent）。 */
  structuredContent: Record<string, unknown>;
  /** 返回记录数（审计用；无列表语义时为 null）。 */
  resultCount?: number;
};

export type McpToolDefinition = {
  name: string;
  description: string;
  requiredScopes: readonly McpScope[];
  /** 工具内部校验用的完整 Zod schema（strict object）。 */
  inputSchema: z.ZodType;
  /** SDK registerTool 的 ZodRawShape（与 inputSchema 同源）。 */
  inputShape: z.ZodRawShape;
  handler: (args: unknown, toolCtx: McpToolContext) => Promise<McpToolResult>;
};

/** 从 strict object schema 提取 SDK 兼容的 ZodRawShape（同源防漂移）。 */
export function shapeOf(schema: z.ZodType): z.ZodRawShape {
  const shape = (schema as unknown as { shape?: unknown }).shape;
  if (typeof shape !== "object" || shape === null) {
    throw new Error("MCP 工具 schema 必须是 z.object（用于提取 shape）");
  }
  return shape as z.ZodRawShape;
}
