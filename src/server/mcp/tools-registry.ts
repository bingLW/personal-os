import type { McpToolDefinition } from "./tools/definition";
import { getPersonalOverviewTool } from "./tools/overview";
import { getWorkSummaryTool } from "./tools/work-summary";
import { getFitnessSummaryTool } from "./tools/fitness-summary";
import { getLearningSummaryTool } from "./tools/learning-summary";
import { searchDiaryTool } from "./tools/search-diary";
import { getDiaryEntryTool } from "./tools/diary-entry";
import { getGoalProgressTool } from "./tools/goal-progress";
import { getReviewHistoryTool } from "./tools/review-history";
import { getCrossDomainAnalyticsTool } from "./tools/cross-domain-analytics";
import { getPersonalTimelineTool } from "./tools/personal-timeline";

/**
 * 工具注册表（Phase D/E 共享）。
 *
 * 从 server-factory 拆出：resources/render.ts 需要同一份清单做
 * "按 scope 裁剪的工具域"（与 tools/list 口径一致），避免循环依赖。
 */

export const MCP_SERVER_NAME = "personal-os-mcp";
export const MCP_SERVER_VERSION = "1.0.0";

/** 全部领域工具（注册顺序即 tools/list 顺序）。 */
export const DOMAIN_TOOLS: readonly McpToolDefinition[] = [
  getPersonalOverviewTool,
  getWorkSummaryTool,
  getFitnessSummaryTool,
  getLearningSummaryTool,
  searchDiaryTool,
  getDiaryEntryTool,
  getGoalProgressTool,
  getReviewHistoryTool,
  getCrossDomainAnalyticsTool,
  getPersonalTimelineTool,
];
