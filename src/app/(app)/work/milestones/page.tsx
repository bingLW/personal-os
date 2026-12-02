import { WorkNav } from "@/components/layout/work-nav";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { MilestoneForm } from "@/components/work/MilestoneForm";
import { MilestoneRow } from "@/components/work/MilestoneRow";
import type { MilestoneDto } from "@/modules/work/dto/milestone";
import { MILESTONE_STATUSES, MILESTONE_STATUS_LABELS } from "@/modules/work/enums";
import {
  listMilestonesQuerySchema,
  type ListMilestonesQuery,
} from "@/modules/work/schemas/milestone";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { milestoneService } from "@/server/services/milestone-service";
import { projectService } from "@/server/services/project-service";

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

export default async function MilestonesPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listMilestonesQuerySchema.safeParse(flat);
  const query: ListMilestonesQuery = parsed.success ? parsed.data : listMilestonesQuerySchema.parse({});

  const result = await milestoneService.list(query, ctx);
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );
  const projectNames = new Map(projectPage.items.map((project) => [project.id, project.name]));

  const filterFields: readonly FilterField[] = [
    {
      key: "status",
      label: "状态",
      kind: "select",
      options: MILESTONE_STATUSES.map((value) => ({ value, label: MILESTONE_STATUS_LABELS[value] })),
    },
    {
      key: "projectId",
      label: "项目",
      kind: "select",
      options: projectPage.items.map((project) => ({ value: project.id, label: project.name })),
    },
  ];

  const columns: readonly DataTableColumn<MilestoneDto>[] = [
    {
      key: "name",
      header: "里程碑",
      render: (milestone) => <MilestoneRow milestone={milestone} timeZone={owner.timezone} />,
    },
    {
      key: "project",
      header: "项目",
      className: "text-ink-muted whitespace-nowrap",
      render: (milestone) =>
        milestone.projectId === null ? "—" : (projectNames.get(milestone.projectId) ?? "—"),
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
      render: (milestone) => <MilestoneRow milestone={milestone} timeZone={owner.timezone} variant="actions" />,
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
    return `/work/milestones?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="里程碑"
        description="计划 / 预测 / 实际三个日期相互独立；改预测不会覆盖计划，空值显示为「—」。"
        actions={
          <details className="relative">
            <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">
              新建里程碑
            </summary>
            <div className="border-border bg-surface absolute right-0 z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-lg border p-4 shadow-lg">
              <MilestoneForm
                projects={projectPage.items.map((project) => ({ id: project.id, label: project.name }))}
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
        rowKey={(milestone) => milestone.id}
        caption="里程碑列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(milestone) => (
          <MilestoneRow
            milestone={milestone}
            timeZone={owner.timezone}
            variant="card"
            projectName={milestone.projectId === null ? null : (projectNames.get(milestone.projectId) ?? null)}
          />
        )}
        emptyState={
          <EmptyState
            title="暂无里程碑"
            description={
              result.meta.total === 0
                ? "还没有里程碑。点击右上角「新建里程碑」创建第一个。"
                : "当前筛选条件下没有匹配的里程碑，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
