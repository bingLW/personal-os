import Link from "next/link";
import { WorkNav } from "@/components/layout/work-nav";
import { ProjectCreateForm } from "@/components/work/ProjectCreateForm";
import { projectStatusLabel, projectStatusTone } from "@/components/work/project-status";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatInTimeZone } from "@/lib/dates";
import {
  listProjectsQuerySchema,
  type ListProjectsQuery,
} from "@/modules/work/schemas/project";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  projectPhaseLabel,
} from "@/modules/work/enums";
import type { ProjectDto } from "@/modules/work/dto/project";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/** 依赖会话与数据库，禁止静态预渲染。 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** RSC 的 searchParams 可能是数组；这里只接受单值，重复键按无效参数处理。 */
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

const FILTER_FIELDS: readonly FilterField[] = [
  {
    key: "status",
    label: "状态",
    kind: "select",
    options: PROJECT_STATUSES.map((value) => ({ value, label: PROJECT_STATUS_LABELS[value] })),
  },
  { key: "phase", label: "阶段", kind: "text", placeholder: "输入阶段名" },
  { key: "clientName", label: "客户", kind: "text", placeholder: "输入客户名" },
  { key: "q", label: "关键词", kind: "text", placeholder: "名称 / 代号 / 客户" },
];

export default async function ProjectsPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const flat = flattenSearchParams(await searchParams);
  const parsed = listProjectsQuerySchema.safeParse(flat);
  const query: ListProjectsQuery = parsed.success
    ? parsed.data
    : listProjectsQuerySchema.parse({});
  const result = await projectService.list(query, createOwnerContext(owner.timezone));

  const columns: readonly DataTableColumn<ProjectDto>[] = [
    {
      key: "name",
      header: "项目",
      render: (project) => (
        <Link
          href={`/work/projects/${project.id}`}
          className="text-accent inline-flex min-h-11 items-center font-medium underline underline-offset-4"
        >
          {project.name}
        </Link>
      ),
    },
    {
      key: "status",
      header: "状态",
      render: (project) => (
        <StatusBadge tone={projectStatusTone(project.status)}>
          {projectStatusLabel(project.status)}
        </StatusBadge>
      ),
    },
    {
      key: "phase",
      header: "阶段",
      render: (project) => projectPhaseLabel(project.phase),
    },
    {
      key: "clientName",
      header: "客户",
      render: (project) => project.clientName ?? "—",
    },
    {
      key: "plannedEnd",
      header: "计划结束",
      render: (project) => project.plannedEndLocalDate ?? "—",
    },
    {
      key: "updatedAt",
      header: "最近更新",
      render: (project) =>
        formatInTimeZone(new Date(project.updatedAt), owner.timezone, {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }),
    },
  ];

  function pageHref(page: number): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(flat)) {
      if (key !== "page" && typeof value === "string" && value !== "") {
        params.set(key, value);
      }
    }
    params.set("page", String(page));
    return `/work/projects?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="项目"
        description="按状态、阶段、客户或关键词筛选；归档项目默认不显示。"
        actions={
          <details className="relative">
            <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">
              新建项目
            </summary>
            <div className="border-border bg-surface absolute right-0 z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-lg border p-4 shadow-lg">
              <ProjectCreateForm />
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

      <FilterBar fields={FILTER_FIELDS} initialValues={flat} />

      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(project) => project.id}
        caption="项目列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(project) => (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Link
                href={`/work/projects/${project.id}`}
                className="text-accent inline-flex min-h-11 min-w-0 items-center break-words font-medium underline underline-offset-4"
              >
                {project.name}
              </Link>
              <StatusBadge tone={projectStatusTone(project.status)}>
                {projectStatusLabel(project.status)}
              </StatusBadge>
            </div>
            <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt>阶段</dt>
              <dd className="text-ink">{projectPhaseLabel(project.phase)}</dd>
              <dt>客户</dt>
              <dd className="text-ink">{project.clientName ?? "—"}</dd>
              <dt>计划结束</dt>
              <dd className="text-ink">{project.plannedEndLocalDate ?? "—"}</dd>
            </dl>
          </div>
        )}
        emptyState={
          <EmptyState
            title="暂无项目"
            description={
              result.meta.total === 0
                ? "还没有项目。点击右上角「新建项目」创建第一个。"
                : "当前筛选条件下没有匹配的项目，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
