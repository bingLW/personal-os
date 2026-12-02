import { WorkNav } from "@/components/layout/work-nav";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { WorkLogForm } from "@/components/work/WorkLogForm";
import { WorkLogRow } from "@/components/work/WorkLogRow";
import type { WorkLogDto } from "@/modules/work/dto/work-log";
import { WORK_LOG_CATEGORIES, WORK_LOG_CATEGORY_LABELS } from "@/modules/work/enums";
import {
  listWorkLogsQuerySchema,
  type ListWorkLogsQuery,
} from "@/modules/work/schemas/work-log";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";
import { workLogService } from "@/server/services/work-log-service";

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

export default async function WorkLogsPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listWorkLogsQuerySchema.safeParse(flat);
  const query: ListWorkLogsQuery = parsed.success ? parsed.data : listWorkLogsQuerySchema.parse({});

  const result = await workLogService.list(query, ctx);
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );
  const projectNames = new Map(projectPage.items.map((project) => [project.id, project.name]));
  const projectOptions = projectPage.items.map((project) => ({ id: project.id, label: project.name }));

  const filterFields: readonly FilterField[] = [
    { key: "fromLocalDate", label: "开始日期", kind: "text", placeholder: "YYYY-MM-DD" },
    { key: "toLocalDate", label: "结束日期", kind: "text", placeholder: "YYYY-MM-DD" },
    {
      key: "projectId",
      label: "项目",
      kind: "select",
      options: projectPage.items.map((project) => ({ value: project.id, label: project.name })),
    },
    {
      key: "category",
      label: "分类",
      kind: "select",
      options: WORK_LOG_CATEGORIES.map((value) => ({ value, label: WORK_LOG_CATEGORY_LABELS[value] })),
    },
    { key: "q", label: "关键词", kind: "text", placeholder: "原文 / 结果" },
  ];

  const columns: readonly DataTableColumn<WorkLogDto>[] = [
    {
      key: "content",
      header: "日志原文",
      render: (log) => <WorkLogRow log={log} projects={projectOptions} timeZone={owner.timezone} />,
    },
    {
      key: "project",
      header: "项目",
      className: "text-ink-muted whitespace-nowrap",
      render: (log) => (log.projectId === null ? "—" : (projectNames.get(log.projectId) ?? "—")),
    },
    {
      key: "occurredLocalDate",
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
        <WorkLogRow log={log} projects={projectOptions} timeZone={owner.timezone} variant="actions" />
      ),
    },
  ];

  function pageHref(page: number): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(flat)) {
      if (key !== "page" && value !== "") {
        params.set(key, value);
      }
    }
    params.set("page", String(page));
    return `/work/work-logs?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="工作日志"
        description="按你设置页的时区解释日期范围；日志可编辑，本阶段不提供删除。"
        actions={
          <details className="relative">
            <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">
              记录工作
            </summary>
            <div className="border-border bg-surface absolute right-0 z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-lg border p-4 shadow-lg">
              <WorkLogForm
                projects={projectOptions}
                timeZone={owner.timezone}
                initialProjectId={flat.projectId ?? ""}
              />
            </div>
          </details>
        }
      />

      <WorkNav />

      {parsed.success ? null : (
        <p role="status" className="text-warning text-sm">
          筛选参数不合法，已显示默认列表。
        </p>
      )}

      <FilterBar fields={filterFields} initialValues={flat} />

      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(log) => log.id}
        caption="工作日志列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(log) => (
          <WorkLogRow
            log={log}
            projects={projectOptions}
            timeZone={owner.timezone}
            variant="card"
            projectName={log.projectId === null ? null : (projectNames.get(log.projectId) ?? null)}
          />
        )}
        emptyState={
          <EmptyState
            title="暂无工作日志"
            description={
              result.meta.total === 0
                ? "还没有工作记录。点击右上角「记录工作」写下第一条。"
                : "当前筛选条件下没有匹配的日志，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
