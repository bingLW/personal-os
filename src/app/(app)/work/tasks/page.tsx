import { WorkNav } from "@/components/layout/work-nav";
import { EmptyState } from "@/components/ui/EmptyState";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { TaskForm } from "@/components/work/TaskForm";
import { TaskRow } from "@/components/work/TaskRow";
import { TASK_VIEWS, TaskViewTabs, type TaskView } from "@/components/work/task-view-tabs";
import { formatInTimeZone } from "@/lib/dates";
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
} from "@/modules/work/enums";
import type { TaskDto } from "@/modules/work/dto/task";
import { listTasksQuerySchema } from "@/modules/work/schemas/task";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";
import { settingsService } from "@/server/services/settings-service";
import { taskService } from "@/server/services/task-service";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function flattenSearchParams(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

const EMPTY_COPY: Record<TaskView, string> = {
  today: "今天没有到期任务。",
  week: "本周没有到期任务。",
  all: "还没有任务。点击右上角「新建任务」创建第一个。",
};

export default async function TasksPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const flat = flattenSearchParams(await searchParams);
  const parsed = listTasksQuerySchema.safeParse(flat);
  const query = parsed.success ? parsed.data : listTasksQuerySchema.parse({});
  const view: TaskView = TASK_VIEWS.some((item) => item.key === query.view) ? query.view : "all";

  const ctx = createOwnerContext(owner.timezone);
  const preferences = await settingsService.getPreferences(owner.id);
  const result = await taskService.list(
    { ...query, view, timeZone: owner.timezone, weekStartsOn: preferences.weekStartsOn },
    ctx,
  );
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );
  const candidates = await taskService.list(
    {
      view: "all",
      includeArchived: false,
      page: 1,
      pageSize: 100,
      timeZone: owner.timezone,
    },
    ctx,
  );

  const projectNames = new Map(projectPage.items.map((project) => [project.id, project.name]));
  const parentCandidates = candidates.items
    .filter((task) => task.parentTaskId === null)
    .map((task) => ({ id: task.id, label: task.title }));

  const filterFields: readonly FilterField[] = [
    {
      key: "status",
      label: "状态",
      kind: "select",
      options: TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value] })),
    },
    {
      key: "priority",
      label: "优先级",
      kind: "select",
      options: TASK_PRIORITIES.map((value) => ({ value, label: TASK_PRIORITY_LABELS[value] })),
    },
    {
      key: "projectId",
      label: "项目",
      kind: "select",
      options: projectPage.items.map((project) => ({ value: project.id, label: project.name })),
    },
    { key: "q", label: "关键词", kind: "text", placeholder: "标题 / 描述" },
  ];

  function completedLabel(task: TaskDto): string | null {
    if (task.completedAt === null) {
      return null;
    }
    return formatInTimeZone(new Date(task.completedAt), owner.timezone, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function pageHref(page: number): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(flat)) {
      if ((key === "page" || key === "view") && typeof value === "string" && value !== "") {
        if (key === "view") params.set("view", value);
      } else if (typeof value === "string" && value !== "") {
        params.set(key, value);
      }
    }
    params.set("view", view);
    params.set("page", String(page));
    return `/work/tasks?${params.toString()}`;
  }

  const columns: readonly DataTableColumn<TaskDto>[] = [
    {
      key: "title",
      header: "任务",
      render: (task) => (
        <TaskRow
          task={task}
          isChild={task.parentTaskId !== null}
          completedAtLabel={completedLabel(task)}
          projectName={task.projectId === null ? null : projectNames.get(task.projectId) ?? null}
        />
      ),
    },
    {
      key: "project",
      header: "项目",
      className: "text-ink-muted whitespace-nowrap",
      render: (task) =>
        task.projectId === null ? "—" : (projectNames.get(task.projectId) ?? "—"),
    },
    {
      key: "updatedAt",
      header: "最近更新",
      className: "text-ink-muted whitespace-nowrap",
      render: (task) =>
        formatInTimeZone(new Date(task.updatedAt), owner.timezone, {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="任务"
        description="今天 / 本周按你的时区计算；逾期项以红色文字和「逾期」字样同时标注。"
        actions={
          <details className="relative">
            <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">
              新建任务
            </summary>
            <div className="border-border bg-surface absolute right-0 z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-lg border p-4 shadow-lg">
              <TaskForm
                projects={projectPage.items.map((project) => ({
                  id: project.id,
                  label: project.name,
                }))}
                parentCandidates={parentCandidates}
              />
            </div>
          </details>
        }
      />

      <WorkNav />
      <TaskViewTabs active={view} extraParams={flat} />

      {parsed.success ? null : (
        <p role="status" className="text-warning text-sm">
          筛选参数不合法，已显示默认列表。
        </p>
      )}

      <FilterBar fields={filterFields} initialValues={flat} />

      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(task) => task.id}
        caption="任务列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(task) => (
          <TaskRow
            task={task}
            isChild={task.parentTaskId !== null}
            completedAtLabel={completedLabel(task)}
            projectName={task.projectId === null ? null : projectNames.get(task.projectId) ?? null}
            variant="card"
          />
        )}
        emptyState={
          <EmptyState
            title="暂无任务"
            description={
              result.meta.total === 0
                ? EMPTY_COPY[view]
                : "当前筛选条件下没有匹配的任务，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
