import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkNav } from "@/components/layout/work-nav";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MilestoneRow } from "@/components/work/MilestoneRow";
import { RaidRow, RaidStatusBadge } from "@/components/work/RaidRow";
import { RiskScoreBadge } from "@/components/work/RiskScoreBadge";
import { TaskRow } from "@/components/work/TaskRow";
import { WorkLogRow } from "@/components/work/WorkLogRow";
import { projectStatusLabel, projectStatusTone } from "@/components/work/project-status";
import { formatInTimeZone } from "@/lib/dates";
import { isAppError } from "@/lib/errors/app-error";
import { paginationSchema } from "@/lib/pagination";
import type { MilestoneDto } from "@/modules/work/dto/milestone";
import type { RaidItemDto } from "@/modules/work/dto/raid";
import type { TaskDto } from "@/modules/work/dto/task";
import type { WorkLogDto } from "@/modules/work/dto/work-log";
import {
  projectPhaseLabel,
  SEVERITY_LABELS,
  TASK_PRIORITY_LABELS,
  WORK_LOG_CATEGORY_LABELS,
} from "@/modules/work/enums";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";
import { projectService } from "@/server/services/project-service";
import { raidService } from "@/server/services/raid-service";
import { settingsService } from "@/server/services/settings-service";
import { taskService } from "@/server/services/task-service";
import { workLogService } from "@/server/services/work-log-service";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const TABS = [
  { key: "overview", label: "概览" },
  { key: "tasks", label: "任务" },
  { key: "milestones", label: "里程碑" },
  { key: "raid", label: "RAID" },
  { key: "work-logs", label: "工作日志" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function resolveTab(value: string | string[] | undefined): TabKey {
  if (typeof value !== "string") {
    return "overview";
  }
  return TABS.find((tab) => tab.key === value)?.key ?? "overview";
}

/** `tab` 属于页面状态，交给领域 query schema 之前必须剔除。 */
function collectQueryParams(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key !== "tab" && typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

function resolvePagination(raw: Record<string, string>): { page: number; pageSize: number } {
  const parsed = paginationSchema.safeParse({
    page: raw.page === undefined ? 1 : raw.page,
    pageSize: raw.pageSize === undefined ? 20 : raw.pageSize,
  });
  return parsed.success ? parsed.data : { page: 1, pageSize: 20 };
}

/** DTO 里的时间都是 UTC ISO 字符串；展示统一走 `@/lib/dates` + owner 时区。 */
function showInstant(value: string | null, timeZone: string): string {
  if (value === null) {
    return "—";
  }
  return formatInTimeZone(new Date(value), timeZone, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function ProjectDetailPage({ params, searchParams }: PageProps) {
  const owner = await requireOwner();
  const { id } = await params;
  const rawParams = await searchParams;
  const tab = resolveTab(rawParams.tab);
  const queryParams = collectQueryParams(rawParams);
  const pagination = resolvePagination(queryParams);
  const timeZone = owner.timezone;
  const ctx = createOwnerContext(timeZone);

  let detail: Awaited<ReturnType<typeof projectService.getById>>;
  try {
    detail = await projectService.getById(id, ctx);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  // 只查当前标签页需要的数据；每个列表都按 projectId 过滤，服务端分页。
  const preferences = tab === "tasks" ? await settingsService.getPreferences(owner.id) : null;
  const tasksPage =
    tab === "tasks"
      ? await taskService.list(
          {
            projectId: detail.id,
            view: "all",
            includeArchived: false,
            page: pagination.page,
            pageSize: pagination.pageSize,
            timeZone,
            weekStartsOn: preferences?.weekStartsOn,
          },
          ctx,
        )
      : null;
  const milestonesPage =
    tab === "milestones"
      ? await milestoneService.list(
          { projectId: detail.id, page: pagination.page, pageSize: pagination.pageSize },
          ctx,
        )
      : null;
  const raidPage =
    tab === "raid"
      ? await raidService.list(
          { projectId: detail.id, page: pagination.page, pageSize: pagination.pageSize },
          ctx,
        )
      : null;
  const workLogsPage =
    tab === "work-logs"
      ? await workLogService.list(
          { projectId: detail.id, page: pagination.page, pageSize: pagination.pageSize },
          ctx,
        )
      : null;

  const projectOptions = [{ id: detail.id, label: detail.name }];

  function pageHref(nextTab: TabKey, page: number): string {
    return `/work/projects/${detail.id}?tab=${nextTab}&page=${page}`;
  }

  const taskColumns: readonly DataTableColumn<TaskDto>[] = [
    {
      key: "title",
      header: "任务",
      render: (task) => (
        <TaskRow
          task={task}
          isChild={task.parentTaskId !== null}
          completedAtLabel={showInstant(task.completedAt, timeZone)}
          projectName={null}
        />
      ),
    },
    {
      key: "due",
      header: "截止",
      className: "text-ink-muted whitespace-nowrap",
      render: (task) => task.dueLocalDate ?? "—",
    },
    {
      key: "priority",
      header: "优先级",
      className: "text-ink-muted whitespace-nowrap",
      render: (task) => TASK_PRIORITY_LABELS[task.priority] ?? task.priority,
    },
  ];

  const milestoneColumns: readonly DataTableColumn<MilestoneDto>[] = [
    {
      key: "name",
      header: "里程碑",
      render: (milestone) => <MilestoneRow milestone={milestone} timeZone={timeZone} />,
    },
    {
      key: "plannedAt",
      header: "计划",
      className: "text-ink whitespace-nowrap",
      render: (milestone) => milestone.plannedLocalDate ?? "—",
    },
    {
      key: "forecastAt",
      header: "预测",
      className: "text-ink whitespace-nowrap",
      render: (milestone) => milestone.forecastLocalDate ?? "—",
    },
    {
      key: "completedAt",
      header: "实际",
      className: "text-ink whitespace-nowrap",
      render: (milestone) => milestone.completedLocalDate ?? "—",
    },
    {
      key: "actions",
      header: "操作",
      render: (milestone) => <MilestoneRow milestone={milestone} timeZone={timeZone} variant="actions" />,
    },
  ];

  const raidColumns: readonly DataTableColumn<RaidItemDto>[] = [
    { key: "title", header: "条目", render: (item) => <RaidRow item={item} /> },
    { key: "status", header: "状态", render: (item) => <RaidStatusBadge status={item.status} /> },
    { key: "risk", header: "评分 / 依据", render: (item) => <RiskScoreBadge risk={item.risk} /> },
    {
      key: "severity",
      header: "严重度",
      className: "text-ink-muted whitespace-nowrap",
      render: (item) => (item.severity === null ? "—" : SEVERITY_LABELS[item.severity]),
    },
    {
      key: "owner",
      header: "责任方",
      className: "text-ink-muted whitespace-nowrap",
      render: (item) => item.ownerLabel ?? "—",
    },
    {
      key: "target",
      header: "目标日",
      className: "text-ink-muted whitespace-nowrap",
      render: (item) => item.targetResolutionLocalDate ?? "—",
    },
    { key: "actions", header: "操作", render: (item) => <RaidRow item={item} variant="actions" /> },
  ];

  const workLogColumns: readonly DataTableColumn<WorkLogDto>[] = [
    {
      key: "content",
      header: "日志原文",
      render: (log) => <WorkLogRow log={log} projects={projectOptions} timeZone={timeZone} />,
    },
    {
      key: "date",
      header: "日期",
      className: "text-ink-muted whitespace-nowrap",
      render: (log) => log.occurredLocalDate,
    },
    {
      key: "category",
      header: "分类",
      className: "text-ink-muted whitespace-nowrap",
      render: (log) => WORK_LOG_CATEGORY_LABELS[log.category] ?? log.category,
    },
    {
      key: "actions",
      header: "操作",
      render: (log) => (
        <WorkLogRow log={log} projects={projectOptions} timeZone={timeZone} variant="actions" />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.name}
        description={
          <>{detail.clientName === null ? "未关联客户" : `客户：${detail.clientName}`} · 项目详情</>
        }
        actions={
          <Link
            href="/work/projects"
            className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm"
          >
            返回项目列表
          </Link>
        }
      />

      <WorkNav />

      <nav aria-label="项目详情分区" className="border-border border-b">
        <ul className="-mb-px flex min-w-max gap-1 overflow-x-auto">
          {TABS.map((item) => {
            const active = item.key === tab;
            return (
              <li key={item.key}>
                <Link
                  href={`/work/projects/${detail.id}?tab=${item.key}`}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center border-b-2 px-3 text-sm transition-colors ${
                    active
                      ? "border-accent text-accent font-medium"
                      : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {tab === "overview" ? (
        <div className="space-y-4">
          <Card title="基本信息">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="space-y-1">
                <dt className="text-ink-subtle">状态</dt>
                <dd>
                  <StatusBadge tone={projectStatusTone(detail.status)}>
                    {projectStatusLabel(detail.status)}
                  </StatusBadge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle">阶段</dt>
                <dd className="text-ink font-medium">{projectPhaseLabel(detail.phase)}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle">项目代号</dt>
                <dd className="text-ink">{detail.code ?? "—"}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle">计划开始</dt>
                <dd className="text-ink">{detail.plannedStartLocalDate ?? "—"}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle">计划结束</dt>
                <dd className="text-ink">{detail.plannedEndLocalDate ?? "—"}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle">实际开始 / 结束</dt>
                <dd className="text-ink">
                  {showInstant(detail.actualStartAt, timeZone)} /{" "}
                  {showInstant(detail.actualEndAt, timeZone)}
                </dd>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <dt className="text-ink-subtle">描述</dt>
                <dd className="text-ink whitespace-pre-wrap">{detail.description ?? "—"}</dd>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <dt className="text-ink-subtle">健康备注</dt>
                <dd className="text-ink whitespace-pre-wrap">{detail.healthNote ?? "—"}</dd>
              </div>
            </dl>
          </Card>

          <Card title="关联内容" description="数量为服务层统计的真实条目数，没有评分或进度估算。">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[
                { key: "tasks", label: "任务", count: detail.counts.tasks, tab: "tasks" as const },
                { key: "milestones", label: "里程碑", count: detail.counts.milestones, tab: "milestones" as const },
                { key: "raid", label: "RAID", count: detail.counts.raidItems, tab: "raid" as const },
                { key: "work-logs", label: "工作日志", count: detail.counts.workLogs, tab: "work-logs" as const },
              ].map((item) => (
                <div key={item.key} className="border-border rounded-md border p-3">
                  <dt className="text-ink-subtle text-xs">{item.label}</dt>
                  <dd className="mt-1">
                    <Link
                      href={`/work/projects/${detail.id}?tab=${item.tab}`}
                      className="text-accent inline-flex min-h-11 items-center text-lg font-medium underline underline-offset-4"
                    >
                      {item.count}
                    </Link>
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      ) : null}

      {tab === "tasks" && tasksPage !== null ? (
        <Card
          title="任务"
          description={`共 ${detail.counts.tasks} 条；状态可直接在行内更改，完成时间由服务端写入。`}
        >
          <DataTable
            columns={taskColumns}
            rows={tasksPage.items}
            rowKey={(task) => task.id}
            caption="本项目任务"
            meta={tasksPage.meta}
            pageHref={(page) => pageHref("tasks", page)}
            renderMobileCard={(task) => (
              <TaskRow
                task={task}
                isChild={task.parentTaskId !== null}
                completedAtLabel={showInstant(task.completedAt, timeZone)}
                projectName={null}
                variant="card"
              />
            )}
            emptyState={
              <EmptyState title="暂无任务" description="这个项目还没有任务，可在「任务」页新建并关联本项目。" />
            }
          />
        </Card>
      ) : null}

      {tab === "milestones" && milestonesPage !== null ? (
        <Card
          title="里程碑"
          description="计划 / 预测 / 实际三个日期相互独立，修改预测不会覆盖计划。"
        >
          <DataTable
            columns={milestoneColumns}
            rows={milestonesPage.items}
            rowKey={(milestone) => milestone.id}
            caption="本项目里程碑"
            meta={milestonesPage.meta}
            pageHref={(page) => pageHref("milestones", page)}
            renderMobileCard={(milestone) => (
              <MilestoneRow milestone={milestone} timeZone={timeZone} variant="card" projectName={detail.name} />
            )}
            emptyState={
              <EmptyState
                title="暂无里程碑"
                description="这个项目还没有里程碑，可在「里程碑」页新建并关联本项目。"
              />
            }
          />
        </Card>
      ) : null}

      {tab === "raid" && raidPage !== null ? (
        <Card title="RAID" description="风险 / 假设 / 问题 / 依赖四类记录；关闭需填写说明。">
          <DataTable
            columns={raidColumns}
            rows={raidPage.items}
            rowKey={(item) => item.id}
            caption="本项目 RAID"
            meta={raidPage.meta}
            pageHref={(page) => pageHref("raid", page)}
            renderMobileCard={(item) => <RaidRow item={item} variant="card" projectName={detail.name} />}
            emptyState={
              <EmptyState title="暂无 RAID 记录" description="这个项目还没有风险类记录，可在「RAID」页新建。" />
            }
          />
        </Card>
      ) : null}

      {tab === "work-logs" && workLogsPage !== null ? (
        <Card title="工作日志" description={`共 ${detail.counts.workLogs} 条，按发生日期倒序分页展示。`}>
          <DataTable
            columns={workLogColumns}
            rows={workLogsPage.items}
            rowKey={(log) => log.id}
            caption="本项目工作日志"
            meta={workLogsPage.meta}
            pageHref={(page) => pageHref("work-logs", page)}
            renderMobileCard={(log) => (
              <WorkLogRow log={log} projects={projectOptions} timeZone={timeZone} variant="card" projectName={detail.name} />
            )}
            emptyState={
              <EmptyState
                title="暂无工作日志"
                description="这个项目还没有工作记录，可在「工作日志」页记录并关联本项目。"
              />
            }
          />
        </Card>
      ) : null}
    </div>
  );
}
