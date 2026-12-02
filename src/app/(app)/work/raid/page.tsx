import { WorkNav } from "@/components/layout/work-nav";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { RaidForm } from "@/components/work/RaidForm";
import { RaidRow, RaidStatusBadge } from "@/components/work/RaidRow";
import { RiskScoreBadge } from "@/components/work/RiskScoreBadge";
import type { RaidItemDto } from "@/modules/work/dto/raid";
import {
  RAID_STATUSES,
  RAID_STATUS_LABELS,
  RAID_TYPES,
  RAID_TYPE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
} from "@/modules/work/enums";
import { listRaidQuerySchema, type ListRaidQuery } from "@/modules/work/schemas/raid";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";
import { raidService } from "@/server/services/raid-service";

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

export default async function RaidPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listRaidQuerySchema.safeParse(flat);
  const query: ListRaidQuery = parsed.success ? parsed.data : listRaidQuerySchema.parse({});

  const result = await raidService.list(query, ctx);
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );
  const projectNames = new Map(projectPage.items.map((project) => [project.id, project.name]));

  const filterFields: readonly FilterField[] = [
    {
      key: "type",
      label: "类型",
      kind: "select",
      options: RAID_TYPES.map((value) => ({ value, label: RAID_TYPE_LABELS[value] })),
    },
    {
      key: "status",
      label: "状态",
      kind: "select",
      options: RAID_STATUSES.map((value) => ({ value, label: RAID_STATUS_LABELS[value] })),
    },
    {
      key: "severity",
      label: "严重度",
      kind: "select",
      options: SEVERITIES.map((value) => ({ value, label: SEVERITY_LABELS[value] })),
    },
    {
      key: "projectId",
      label: "项目",
      kind: "select",
      options: projectPage.items.map((project) => ({ value: project.id, label: project.name })),
    },
    { key: "q", label: "关键词", kind: "text", placeholder: "标题 / 描述" },
  ];

  const columns: readonly DataTableColumn<RaidItemDto>[] = [
    {
      key: "title",
      header: "条目",
      render: (item) => <RaidRow item={item} />,
    },
    {
      key: "status",
      header: "状态",
      render: (item) => <RaidStatusBadge status={item.status} />,
    },
    {
      key: "risk",
      header: "评分 / 依据",
      render: (item) => <RiskScoreBadge risk={item.risk} />,
    },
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
    {
      key: "actions",
      header: "操作",
      render: (item) => <RaidRow item={item} variant="actions" />,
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
    return `/work/raid?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="RAID"
        description="风险 / 假设 / 问题 / 依赖四类记录；只有「风险」显示评分与计算依据，关闭必须填写说明。"
        actions={
          <details className="relative">
            <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium">
              新建 RAID
            </summary>
            <div className="border-border bg-surface absolute right-0 z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-lg border p-4 shadow-lg">
              <RaidForm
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
        rowKey={(item) => item.id}
        caption="RAID 列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(item) => (
          <RaidRow
            item={item}
            variant="card"
            projectName={item.projectId === null ? null : (projectNames.get(item.projectId) ?? null)}
          />
        )}
        emptyState={
          <EmptyState
            title="暂无 RAID 记录"
            description={
              result.meta.total === 0
                ? "还没有风险类记录。点击右上角「新建 RAID」创建第一条。"
                : "当前筛选条件下没有匹配的记录，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
