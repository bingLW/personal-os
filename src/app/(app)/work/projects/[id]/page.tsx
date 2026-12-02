import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkNav } from "@/components/layout/work-nav";
import { projectStatusLabel, projectStatusTone } from "@/components/work/project-status";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatInTimeZone } from "@/lib/dates";
import { isAppError } from "@/lib/errors/app-error";
import {
  MILESTONE_STATUS_LABELS,
  RAID_STATUS_LABELS,
  RAID_TYPE_LABELS,
  TASK_STATUS_LABELS,
  WORK_LOG_CATEGORY_LABELS,
  projectPhaseLabel,
} from "@/modules/work/enums";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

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
  const hit = TABS.find((tab) => tab.key === value);
  return hit?.key ?? "overview";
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
  const tab = resolveTab((await searchParams).tab);

  let detail: Awaited<ReturnType<typeof projectService.getById>>;
  try {
    detail = await projectService.getById(id, createOwnerContext(owner.timezone));
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const timeZone = owner.timezone;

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

          <Card title="关联内容" description="这里只显示真实条目数与最近 5 条，没有评分或进度估算。">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div className="border-border rounded-md border p-3">
                <dt className="text-ink-subtle text-xs">任务</dt>
                <dd className="text-ink mt-1 text-lg font-medium">{detail.counts.tasks}</dd>
              </div>
              <div className="border-border rounded-md border p-3">
                <dt className="text-ink-subtle text-xs">里程碑</dt>
                <dd className="text-ink mt-1 text-lg font-medium">{detail.counts.milestones}</dd>
              </div>
              <div className="border-border rounded-md border p-3">
                <dt className="text-ink-subtle text-xs">RAID</dt>
                <dd className="text-ink mt-1 text-lg font-medium">{detail.counts.raidItems}</dd>
              </div>
              <div className="border-border rounded-md border p-3">
                <dt className="text-ink-subtle text-xs">工作日志</dt>
                <dd className="text-ink mt-1 text-lg font-medium">{detail.counts.workLogs}</dd>
              </div>
            </dl>
          </Card>
        </div>
      ) : null}

      {tab === "tasks" ? (
        <Card title="任务" description={`共 ${detail.counts.tasks} 条，下面最多展示最近 5 条。`}>
          {detail.recentTasks.length === 0 ? (
            <EmptyState title="暂无任务" description="这个项目还没有任务记录。" />
          ) : (
            <ul className="divide-border divide-y text-sm">
              {detail.recentTasks.map((task) => (
                <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="text-ink min-w-0 break-words font-medium">{task.title}</span>
                  <span className="text-ink-subtle text-xs">
                    {TASK_STATUS_LABELS[task.status as keyof typeof TASK_STATUS_LABELS] ?? task.status}
                    {task.dueLocalDate === null ? "" : ` · 截止 ${task.dueLocalDate}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "milestones" ? (
        <Card
          title="里程碑"
          description="计划 / 预测 / 实际三个日期相互独立，修改预测不会覆盖计划。"
        >
          {detail.recentMilestones.length === 0 ? (
            <EmptyState title="暂无里程碑" description="这个项目还没有里程碑记录。" />
          ) : (
            <ul className="divide-border divide-y text-sm">
              {detail.recentMilestones.map((milestone) => (
                <li key={milestone.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink min-w-0 break-words font-medium">{milestone.name}</span>
                    <span className="text-ink-subtle text-xs">
                      {MILESTONE_STATUS_LABELS[
                        milestone.status as keyof typeof MILESTONE_STATUS_LABELS
                      ] ?? milestone.status}
                    </span>
                  </div>
                  <p className="text-ink-muted text-xs">
                    计划 {milestone.plannedLocalDate ?? "—"} · 预测{" "}
                    {milestone.forecastAt === null ? "—" : showInstant(milestone.forecastAt, timeZone)}{" "}
                    · 实际 {showInstant(milestone.completedAt, timeZone)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "raid" ? (
        <Card title="RAID" description="风险 / 假设 / 问题 / 依赖四类记录。">
          {detail.recentRaidItems.length === 0 ? (
            <EmptyState title="暂无 RAID 记录" description="这个项目还没有风险类记录。" />
          ) : (
            <ul className="divide-border divide-y text-sm">
              {detail.recentRaidItems.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="text-ink min-w-0 break-words font-medium">{item.title}</span>
                  <span className="text-ink-subtle text-xs">
                    {RAID_TYPE_LABELS[item.type as keyof typeof RAID_TYPE_LABELS] ?? item.type} ·{" "}
                    {RAID_STATUS_LABELS[item.status as keyof typeof RAID_STATUS_LABELS] ?? item.status}
                    {item.riskScoreOverride === null ? "" : ` · 人工评分 ${item.riskScoreOverride}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "work-logs" ? (
        <Card title="工作日志" description={`共 ${detail.counts.workLogs} 条，下面最多展示最近 5 条。`}>
          {detail.recentWorkLogs.length === 0 ? (
            <EmptyState title="暂无工作日志" description="这个项目还没有工作记录。" />
          ) : (
            <ul className="divide-border divide-y text-sm">
              {detail.recentWorkLogs.map((log) => (
                <li key={log.id} className="space-y-1 py-3">
                  <p className="text-ink whitespace-pre-wrap">{log.content}</p>
                  <p className="text-ink-subtle text-xs">
                    {log.occurredLocalDate} ·{" "}
                    {WORK_LOG_CATEGORY_LABELS[
                      log.category as keyof typeof WORK_LOG_CATEGORY_LABELS
                    ] ?? log.category}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </div>
  );
}
