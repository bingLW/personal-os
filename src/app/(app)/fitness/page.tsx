import Link from "next/link";
import { DeleteSessionButton } from "@/components/fitness/DeleteSessionButton";
import { DuplicateSessionButton } from "@/components/fitness/DuplicateSessionButton";
import { SessionForm } from "@/components/fitness/SessionForm";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { toLocalDate } from "@/lib/dates";
import type { WorkoutSessionDto } from "@/modules/fitness/dto";
import {
  WORKOUT_TYPES,
  WORKOUT_TYPE_LABELS,
  listWorkoutSessionsQuerySchema,
  type WorkoutType,
} from "@/modules/fitness/schemas";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { exerciseService } from "@/server/services/exercise-service";
import { workoutService } from "@/server/services/workout-service";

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

const TYPE_TONES: Record<WorkoutType, StatusTone> = {
  STRENGTH: "info",
  CARDIO: "success",
  CYCLING: "warning",
  CUSTOM: "neutral",
};

function formatVolume(session: WorkoutSessionDto): string {
  if (session.workoutType !== "STRENGTH") {
    return "—";
  }
  const value = session.totalVolume;
  const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${text} kg·次`;
}

export default async function FitnessPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);
  const parsed = listWorkoutSessionsQuerySchema.safeParse(flat);
  const query = parsed.success ? parsed.data : listWorkoutSessionsQuerySchema.parse({});

  const result = await workoutService.list(query, ctx);
  const exercises = await exerciseService.list({ page: 1, pageSize: 100 }, ctx);
  const todayLocalDate = toLocalDate(ctx.now, owner.timezone);
  const exerciseNames = exercises.items.map((exercise) => exercise.name);

  const filterFields: readonly FilterField[] = [
    {
      key: "workoutType",
      label: "类型",
      kind: "select",
      options: WORKOUT_TYPES.map((value) => ({ value, label: WORKOUT_TYPE_LABELS[value] })),
    },
  ];

  const columns: readonly DataTableColumn<WorkoutSessionDto>[] = [
    {
      key: "date",
      header: "日期",
      render: (session) => (
        <div className="min-w-0 space-y-1">
          <p className="text-ink whitespace-nowrap text-sm font-medium">
            {session.occurredLocalDate}
          </p>
          <StatusBadge tone={TYPE_TONES[session.workoutType] ?? "neutral"}>
            {WORKOUT_TYPE_LABELS[session.workoutType] ?? session.workoutType}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: "duration",
      header: "时长",
      className: "text-ink-muted whitespace-nowrap",
      render: (session) =>
        session.durationMinutes === null ? "—" : `${session.durationMinutes} 分钟`,
    },
    {
      key: "sets",
      header: "组数",
      className: "text-ink-muted whitespace-nowrap",
      render: (session) => `${session.setsCount} 组`,
    },
    {
      key: "volume",
      header: "总容量",
      className: "text-ink-muted whitespace-nowrap",
      render: (session) => formatVolume(session),
    },
    {
      key: "actions",
      header: "操作",
      className: "whitespace-nowrap",
      render: (session) => (
        <div className="flex flex-wrap items-center gap-1">
          <DuplicateSessionButton
            session={{ id: session.id, occurredLocalDate: session.occurredLocalDate }}
            todayLocalDate={todayLocalDate}
          />
          <DeleteSessionButton
            session={{ id: session.id, occurredLocalDate: session.occurredLocalDate }}
          />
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
    return `/fitness?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="健身"
        description="记录力量 / 有氧 / 骑行训练与动作组；总容量只统计力量训练的「重量 × 次数」。"
        actions={
          <Link
            href="/fitness/metrics"
            className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            身体指标
          </Link>
        }
      />

      <Card title="新建训练" description="类型、日期、时长、强度与至少一组动作，填完即可创建。">
        <SessionForm todayLocalDate={todayLocalDate} exerciseNames={exerciseNames} />
      </Card>

      <section className="space-y-3">
        <h2 className="text-ink text-base font-semibold">训练记录</h2>

        {parsed.success ? null : (
          <p role="status" className="text-warning text-sm">
            筛选参数不合法，已显示默认列表。
          </p>
        )}

        <FilterBar fields={filterFields} initialValues={flat} />

        <DataTable
          columns={columns}
          rows={result.items}
          rowKey={(session) => session.id}
          caption="训练记录列表"
          meta={result.meta}
          pageHref={pageHref}
          renderMobileCard={(session) => (
            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink text-sm font-medium">{session.occurredLocalDate}</p>
                <StatusBadge tone={TYPE_TONES[session.workoutType] ?? "neutral"}>
                  {WORKOUT_TYPE_LABELS[session.workoutType] ?? session.workoutType}
                </StatusBadge>
              </div>

              <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt>时长</dt>
                <dd className="text-ink">
                  {session.durationMinutes === null ? "—" : `${session.durationMinutes} 分钟`}
                </dd>
                <dt>组数</dt>
                <dd className="text-ink">{session.setsCount} 组</dd>
                <dt>总容量</dt>
                <dd className="text-ink">{formatVolume(session)}</dd>
                {session.notes === null ? null : (
                  <>
                    <dt>备注</dt>
                    <dd className="text-ink min-w-0 break-words">{session.notes}</dd>
                  </>
                )}
              </dl>

              <div className="flex flex-wrap items-center gap-2">
                <DuplicateSessionButton
                  session={{ id: session.id, occurredLocalDate: session.occurredLocalDate }}
                  todayLocalDate={todayLocalDate}
                />
                <DeleteSessionButton
                  session={{ id: session.id, occurredLocalDate: session.occurredLocalDate }}
                />
              </div>
            </div>
          )}
          emptyState={
            <EmptyState
              title="暂无训练记录"
              description={
                result.meta.total === 0
                  ? "还没有训练记录。用上面的「新建训练」记录第一次训练。"
                  : "当前筛选条件下没有匹配的训练，试试重置筛选。"
              }
            />
          }
        />
      </section>
    </div>
  );
}
