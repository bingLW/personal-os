import { CaptureSuggestionDialog } from "@/components/capture/CaptureSuggestionDialog";
import { ConvertDialog } from "@/components/capture/ConvertDialog";
import { DeleteCaptureButton } from "@/components/capture/DeleteCaptureButton";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import type { QuickCaptureDto } from "@/modules/capture/dto";
import {
  CAPTURE_STATUS_LABELS,
  CAPTURE_STATUSES,
  CONVERTIBLE_CAPTURE_STATUSES,
  listCapturesQuerySchema,
  type CaptureStatus,
  type ListCapturesQuery,
} from "@/modules/capture/schemas";
import {
  CAPTURE_DOMAIN_LABELS,
  CAPTURE_DOMAINS,
  type CaptureDomain,
} from "@/modules/work/enums";
import { aiConfigFromEnv } from "@/server/ai/server-config";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { captureService } from "@/server/services/capture-service";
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

const DOMAIN_TONES: Record<CaptureDomain, StatusTone> = {
  WORK: "info",
  FITNESS: "success",
  LEARNING: "warning",
  PERSONAL: "neutral",
  UNCLASSIFIED: "neutral",
};

const STATUS_TONES: Record<CaptureStatus, StatusTone> = {
  DRAFT: "neutral",
  PENDING_TRIAGE: "warning",
  CONFIRMED: "success",
  ARCHIVED: "info",
};

function summary(rawText: string): string {
  return rawText.length > 60 ? `${rawText.slice(0, 60)}…` : rawText;
}

/** 只有草稿/待整理可以转换；已确认与已归档显示纯文本，不给会 409 的按钮。 */
function canConvert(status: CaptureStatus): boolean {
  return CONVERTIBLE_CAPTURE_STATUSES.includes(status);
}

function ConvertAction({
  capture,
  projects,
  timeZone,
}: {
  capture: QuickCaptureDto;
  projects: readonly { id: string; label: string }[];
  timeZone: string;
}) {
  if (!canConvert(capture.status)) {
    return <span className="text-ink-subtle text-sm">—</span>;
  }
  return (
    <ConvertDialog
      capture={{
        id: capture.id,
        rawText: capture.rawText,
        projectId: capture.projectId,
        status: capture.status,
      }}
      projects={projects}
      timeZone={timeZone}
    />
  );
}

export default async function InboxPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const aiEnabled = aiConfigFromEnv().enabled;
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listCapturesQuerySchema.safeParse(flat);
  const query: ListCapturesQuery = parsed.success ? parsed.data : listCapturesQuerySchema.parse({});

  const result = await captureService.list(query, ctx);
  const projectPage = await projectService.list(
    { includeArchived: false, page: 1, pageSize: 100 },
    ctx,
  );
  const projectNames = new Map(projectPage.items.map((project) => [project.id, project.name]));
  const projectOptions = projectPage.items.map((project) => ({
    id: project.id,
    label: project.name,
  }));

  const filterFields: readonly FilterField[] = [
    {
      key: "domain",
      label: "领域",
      kind: "select",
      options: CAPTURE_DOMAINS.map((value) => ({ value, label: CAPTURE_DOMAIN_LABELS[value] })),
    },
    {
      key: "status",
      label: "状态",
      kind: "select",
      options: CAPTURE_STATUSES.map((value) => ({ value, label: CAPTURE_STATUS_LABELS[value] })),
    },
    { key: "q", label: "关键词", kind: "text", placeholder: "搜原文" },
  ];

  const columns: readonly DataTableColumn<QuickCaptureDto>[] = [
    {
      key: "rawText",
      header: "原文摘要",
      render: (capture) => (
        <p className="text-ink min-w-0 break-words whitespace-pre-wrap text-sm">
          {summary(capture.rawText)}
        </p>
      ),
    },
    {
      key: "domain",
      header: "领域",
      render: (capture) => (
        <StatusBadge tone={DOMAIN_TONES[capture.domain] ?? "neutral"}>
          {CAPTURE_DOMAIN_LABELS[capture.domain] ?? capture.domain}
        </StatusBadge>
      ),
    },
    {
      key: "status",
      header: "状态",
      render: (capture) => (
        <StatusBadge tone={STATUS_TONES[capture.status] ?? "neutral"}>
          {CAPTURE_STATUS_LABELS[capture.status] ?? capture.status}
        </StatusBadge>
      ),
    },
    {
      key: "occurredLocalDate",
      header: "日期",
      className: "text-ink-muted whitespace-nowrap",
      render: (capture) => capture.occurredLocalDate,
    },
    {
      key: "project",
      header: "项目",
      className: "text-ink-muted whitespace-nowrap",
      render: (capture) =>
        capture.projectId === null ? "—" : (projectNames.get(capture.projectId) ?? "—"),
    },
    {
      key: "actions",
      header: "操作",
      className: "whitespace-nowrap",
      render: (capture) => (
        <div className="flex flex-wrap items-center gap-1">
          <ConvertAction
            capture={capture}
            projects={projectOptions}
            timeZone={owner.timezone}
          />
          {aiEnabled ? (
            <CaptureSuggestionDialog capture={capture} projects={projectOptions} />
          ) : null}
          <DeleteCaptureButton capture={{ id: capture.id, rawText: capture.rawText }} />
        </div>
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
    return `/inbox?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="收件箱"
        description="先看原文，再决定转成工作日志、任务或 RAID 条目；转换不改写原文，删除需二次确认。"
      />

      {parsed.success ? null : (
        <p role="status" className="text-warning text-sm">
          筛选参数不合法，已显示默认列表。
        </p>
      )}

      <FilterBar fields={filterFields} initialValues={flat} />

      <DataTable
        columns={columns}
        rows={result.items}
        rowKey={(capture) => capture.id}
        caption="收件箱列表"
        meta={result.meta}
        pageHref={pageHref}
        renderMobileCard={(capture) => (
          <div className="min-w-0 space-y-3">
            <p className="text-ink min-w-0 break-words whitespace-pre-wrap text-sm">
              {summary(capture.rawText)}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone={DOMAIN_TONES[capture.domain] ?? "neutral"}>
                {CAPTURE_DOMAIN_LABELS[capture.domain] ?? capture.domain}
              </StatusBadge>
              <StatusBadge tone={STATUS_TONES[capture.status] ?? "neutral"}>
                {CAPTURE_STATUS_LABELS[capture.status] ?? capture.status}
              </StatusBadge>
            </div>
            <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt>日期</dt>
              <dd className="text-ink">{capture.occurredLocalDate}</dd>
              <dt>项目</dt>
              <dd className="text-ink min-w-0 break-words">
                {capture.projectId === null ? "—" : (projectNames.get(capture.projectId) ?? "—")}
              </dd>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              <ConvertAction
                capture={capture}
                projects={projectOptions}
                timeZone={owner.timezone}
              />
              {aiEnabled ? (
                <CaptureSuggestionDialog capture={capture} projects={projectOptions} />
              ) : null}
              <DeleteCaptureButton capture={{ id: capture.id, rawText: capture.rawText }} />
            </div>
          </div>
        )}
        emptyState={
          <EmptyState
            title="暂无记录"
            description={
              result.meta.total === 0
                ? "还没有快速记录。去「快速记录」写下第一条。"
                : "当前筛选条件下没有匹配的记录，试试重置筛选。"
            }
          />
        }
      />
    </div>
  );
}
