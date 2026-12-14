import { z } from "zod";
import { localDateSchema } from "@/lib/schemas/common";
import {
  buildMeta,
  mcpTimeZoneField,
  resolveMcpRange,
  type McpToolContext,
} from "./shared";
import { shapeOf, type McpToolDefinition, type McpToolResult } from "./definition";
import { projectService } from "@/server/services/project-service";
import { taskService } from "@/server/services/task-service";
import { milestoneService } from "@/server/services/milestone-service";
import { raidService } from "@/server/services/raid-service";
import { workLogService } from "@/server/services/work-log-service";

/**
 * get_work_summary（Phase D / 工具 2）。
 *
 * 五服务组合：project / task / milestone / raid / workLog 的区间计数 +
 * 重要记录（ID + 标题，截断条数）。
 *
 * D2 裁定：WorkLog.durationMinutes 可空 → 只统计非空值；
 * `dataQuality.warnings` 写"N 条中 M 条有时长"。空值不当 0。
 */

const inputSchema = z
  .object({
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    timeZone: mcpTimeZoneField,
  })
  .strict();

const IMPORTANT_LIMIT = 10;

/** 标题裁剪（防超长文本进上下文）。 */
function clipTitle(title: string, max = 120): string {
  return title.length <= max ? title : `${title.slice(0, max)}…`;
}

export const getWorkSummaryTool: McpToolDefinition = {
  name: "get_work_summary",
  description:
    "汇总指定区间（默认最近 30 天）的工作数据：项目、任务、里程碑、RAID、工作日志的计数与重要记录。" +
    "工作日志时长只统计已填写 durationMinutes 的记录。需要 scope：read:work。",
  requiredScopes: ["read:work"],
  inputSchema,
  inputShape: shapeOf(inputSchema),
  handler: async (args, toolCtx: McpToolContext): Promise<McpToolResult> => {
    const input = inputSchema.parse(args ?? {});
    const { ctx } = toolCtx;
    const range = resolveMcpRange(input, 30, ctx.timeZone, ctx.now);

    const [projects, tasks, milestones, raids, workLogs] = await Promise.all([
      projectService.list({ page: 1, pageSize: 100, includeArchived: false }, ctx),
      taskService.list(
        { view: "all", page: 1, pageSize: 100, includeArchived: false }, ctx,
      ),
      milestoneService.list({ page: 1, pageSize: 100 }, ctx),
      raidService.list({ page: 1, pageSize: 100 }, ctx),
      workLogService.list(
        {
          page: 1,
          pageSize: 100,
          fromLocalDate: range.fromLocalDate,
          toLocalDate: addDaysBack(range),
        },
        ctx,
      ),
    ]);

    // D2：只统计非空 durationMinutes
    const logs = workLogs.items;
    const logsWithDuration = logs.filter((log) => log.durationMinutes !== null);
    const totalMinutes = logsWithDuration.reduce(
      (sum, log) => sum + (log.durationMinutes ?? 0),
      0,
    );
    const warnings: string[] = [];
    if (logs.length > 0 && logsWithDuration.length < logs.length) {
      warnings.push(
        `${logs.length} 条工作日志中 ${logsWithDuration.length} 条填写了时长；总时长只覆盖这部分记录，其余不计入`,
      );
    }

    const completedTasks = tasks.items.filter((t) => t.status === "DONE");
    const openRaids = raids.items.filter(
      (r) => r.status !== "MITIGATED" && r.status !== "CLOSED" && r.status !== "ACCEPTED",
    );

    const dataLimitations = [
      "日志条数不代表工作时长；时长仅来自显式填写的 durationMinutes 字段",
      "项目 / 任务 / RAID 计数为当前快照（current），非区间事件",
    ];

    const sources = [
      {
        domain: "work",
        recordType: "projects (current snapshot)",
        recordIds: projects.items.slice(0, IMPORTANT_LIMIT).map((p) => p.id),
        count: projects.meta.total,
        lastUpdatedAt: projects.items[0]?.updatedAt ?? null,
      },
      {
        domain: "work",
        recordType: "tasks (current snapshot, top page)",
        recordIds: tasks.items.slice(0, IMPORTANT_LIMIT).map((t) => t.id),
        count: tasks.meta.total,
        lastUpdatedAt: tasks.items[0]?.updatedAt ?? null,
      },
      {
        domain: "work",
        recordType: "milestones (current snapshot)",
        recordIds: milestones.items.slice(0, IMPORTANT_LIMIT).map((m) => m.id),
        count: milestones.meta.total,
        lastUpdatedAt: milestones.items[0]?.updatedAt ?? null,
      },
      {
        domain: "work",
        recordType: "raid items (current snapshot)",
        recordIds: raids.items.slice(0, IMPORTANT_LIMIT).map((r) => r.id),
        count: raids.meta.total,
        lastUpdatedAt: raids.items[0]?.updatedAt ?? null,
      },
      {
        domain: "work",
        recordType: "work logs (range events)",
        recordIds: workLogs.items.slice(0, IMPORTANT_LIMIT).map((l) => l.id),
        count: workLogs.meta.total,
        lastUpdatedAt: workLogs.items[0]?.updatedAt ?? null,
      },
    ];

    return {
      structuredContent: {
        ...buildMeta(range, sources, dataLimitations, warnings),
        summary: {
          activeProjects: projects.meta.total,
          tasksTotal: tasks.meta.total,
          tasksCompletedCurrent: completedTasks.length,
          milestonesTotal: milestones.meta.total,
          raidOpenCurrent: openRaids.length,
          workLogsInRange: workLogs.meta.total,
          workLogMinutesWithDuration: totalMinutes,
        },
        importantRecords: {
          projects: projects.items.slice(0, IMPORTANT_LIMIT).map((p) => ({
            id: p.id,
            title: clipTitle(p.name),
            status: p.status,
            phase: p.phase,
          })),
          completedTasks: completedTasks.slice(0, IMPORTANT_LIMIT).map((t) => ({
            id: t.id,
            title: clipTitle(t.title),
            completedAt: t.completedAt,
          })),
          openRaidItems: openRaids.slice(0, IMPORTANT_LIMIT).map((r) => ({
            id: r.id,
            title: clipTitle(r.title),
            type: r.type,
            severity: r.severity,
            status: r.status,
          })),
        },
      },
      resultCount: workLogs.meta.total,
    };
  },
};

function addDaysBack(range: { toLocalDateExclusive: string }): string {
  // workLog 的 toLocalDate 是"含当日"
  const [y, m, d] = range.toLocalDateExclusive.split("-").map(Number);
  const ms = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) - 86_400_000;
  const date = new Date(ms);
  const yyyy = String(date.getUTCFullYear()).padStart(4, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
