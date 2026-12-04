import Link from "next/link";
import { GoalForm } from "@/components/learning/GoalForm";
import { GoalRow } from "@/components/learning/GoalRow";
import { DeleteStudySessionButton } from "@/components/learning/DeleteStudySessionButton";
import { StudySessionForm } from "@/components/learning/StudySessionForm";
import { StudySessionRow } from "@/components/learning/StudySessionRow";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterBar, type FilterField } from "@/components/ui/FilterBar";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { toLocalDate } from "@/lib/dates";
import { MAX_PAGE_SIZE, type PageMeta } from "@/lib/pagination";
import type { LearningGoalDto, StudySessionDto } from "@/modules/learning/dto";
import {
  LEARNING_GOAL_STATUSES,
  LEARNING_GOAL_STATUS_LABELS,
  listLearningGoalsQuerySchema,
  listStudySessionsQuerySchema,
} from "@/modules/learning/schemas";
import { requireOwner } from "@/server/auth/current-owner";
import { createOwnerContext } from "@/server/services/context";
import { learningGoalService } from "@/server/services/learning-goal-service";
import { studySessionService } from "@/server/services/study-session-service";

/**
 * 学习页（T28）：上半区是「学习目标」，下半区是「学习记录」。
 *
 * 设计取舍：
 * - 目标列表**用 `<ul>` 而不是 `DataTable`**：每行有 0–3 个状态按钮 + 1 个快捷入口，
 *   `DataTable` 会同时渲染桌面表格与移动卡片，导致同一组按钮在 DOM 里出现两次
 *   （对自动化与读屏都是噪音）。学习记录列表只有一个删除按钮，仍用 `DataTable`
 *   保持与其它列表页一致的表格/卡片切换。
 * - 两个列表各自分页：目标用 `page`，记录用 `sessionPage`，互不干扰。
 * - 目标筛选（status / q）走 `FilterBar`（写回 URL）；记录筛选用原生 `GET` 表单，
 *   这样能直接用 `type="date"` 的区间输入且不引入额外客户端状态。
 * - 所有列表都从服务端读：删除记录后 `router.refresh()` 即可让目标的
 *   `totalMinutes` / `studyCount` 回落，前端不做任何累计计算。
 */
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** 把 `searchParams` 收成单值 map；同名多值只取第一个（本页没有多值参数）。 */
function flattenSearchParams(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      result[key] = value;
    } else if (Array.isArray(value)) {
      const first = value[0];
      if (first !== undefined) {
        result[key] = first;
      }
    }
  }
  return result;
}

/** 丢掉空串：原生 GET 表单会把没填的输入框提交成 `key=`，直接喂给 schema 会 400。 */
function compact(values: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      result[key] = value;
    }
  }
  return result;
}

/** 在现有查询串上覆盖若干参数，`null` 表示删除该参数。 */
function buildHref(
  flat: Record<string, string>,
  overrides: Record<string, string | null>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(flat)) {
    if (value !== "") {
      params.set(key, value);
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null || value === "") {
      params.delete(key);
    } else {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query === "" ? "/learning" : `/learning?${query}`;
}

/** 目标列表的分页条（`DataTable` 的 footer 只服务于表格，这里自己实现一份）。 */
function GoalPager({ meta, pageHref }: { meta: PageMeta; pageHref: (page: number) => string }) {
  const hasPages = meta.totalPages > 1;
  return (
    <div className="border-border text-ink-muted mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
      <span>
        共 {meta.total} 个目标
        {hasPages ? ` · 第 ${meta.page} / ${meta.totalPages} 页` : ""}
      </span>
      {hasPages ? (
        <div className="flex gap-2">
          {meta.page > 1 ? (
            <Link
              href={pageHref(meta.page - 1)}
              className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3"
            >
              上一页
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="border-border text-ink-subtle inline-flex min-h-11 items-center rounded-md border px-3 opacity-50"
            >
              上一页
            </span>
          )}
          {meta.page < meta.totalPages ? (
            <Link
              href={pageHref(meta.page + 1)}
              className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-3"
            >
              下一页
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="border-border text-ink-subtle inline-flex min-h-11 items-center rounded-md border px-3 opacity-50"
            >
              下一页
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

export default async function LearningPage({ searchParams }: PageProps) {
  const owner = await requireOwner();
  const ctx = createOwnerContext(owner.timezone);
  const flat = flattenSearchParams(await searchParams);

  const goalQuery = listLearningGoalsQuerySchema.safeParse(
    compact({ status: flat.status, subject: flat.subject, q: flat.q, page: flat.page }),
  );
  const goals = await learningGoalService.list(
    goalQuery.success ? goalQuery.data : listLearningGoalsQuerySchema.parse({}),
    ctx,
  );

  const sessionQuery = listStudySessionsQuerySchema.safeParse(
    compact({
      goalId: flat.goalId,
      fromLocalDate: flat.fromLocalDate,
      toLocalDate: flat.toLocalDate,
      page: flat.sessionPage,
    }),
  );
  const sessions = await studySessionService.list(
    sessionQuery.success ? sessionQuery.data : listStudySessionsQuerySchema.parse({}),
    ctx,
  );

  // 下拉框需要全量目标（含已归档：归档也要能在 UI 里看到并关联到历史记录）。
  // 目标数量是个人级数据，100 条足够；超出时下拉框截断，但列表仍然完整分页。
  const goalOptions = await learningGoalService.list({ page: 1, pageSize: MAX_PAGE_SIZE }, ctx);
  const todayLocalDate = toLocalDate(ctx.now, owner.timezone);
  const requestedGoalId = flat.newSessionGoalId ?? "";
  const defaultGoalId = goalOptions.items.some((goal) => goal.id === requestedGoalId)
    ? requestedGoalId
    : "";

  const goalFilterFields: readonly FilterField[] = [
    {
      key: "status",
      label: "状态",
      kind: "select",
      options: LEARNING_GOAL_STATUSES.map((status) => ({
        value: status,
        label: LEARNING_GOAL_STATUS_LABELS[status],
      })),
    },
    { key: "q", label: "关键词", kind: "text", placeholder: "标题或学科" },
  ];

  const sessionColumns: readonly DataTableColumn<StudySessionDto>[] = [
    {
      key: "date",
      header: "日期",
      render: (session) => (
        <span className="text-ink text-sm font-medium whitespace-nowrap">
          {session.occurredLocalDate}
        </span>
      ),
    },
    {
      key: "content",
      header: "内容",
      render: (session) => (
        <div className="min-w-0 space-y-1">
          <p className="text-ink text-sm break-words whitespace-pre-line">{session.content}</p>
          {session.resource === null ? null : (
            <p className="text-ink-subtle text-xs break-words">资源：{session.resource}</p>
          )}
        </div>
      ),
    },
    {
      key: "duration",
      header: "时长",
      className: "text-ink-muted whitespace-nowrap",
      render: (session) => `${session.durationMinutes} 分钟`,
    },
    {
      key: "goal",
      header: "所属目标",
      className: "text-ink-muted",
      render: (session) => (
        <span className="break-words">{session.goalTitle ?? "未关联目标"}</span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      className: "whitespace-nowrap",
      render: (session) => (
        <DeleteStudySessionButton
          session={{
            id: session.id,
            occurredLocalDate: session.occurredLocalDate,
            content: session.content,
          }}
        />
      ),
    },
  ];

  function goalPageHref(page: number): string {
    return buildHref(flat, { page: page <= 1 ? null : String(page) });
  }

  function sessionPageHref(page: number): string {
    return buildHref(flat, { sessionPage: page <= 1 ? null : String(page) });
  }

  function recordHref(goal: LearningGoalDto): string {
    return `${buildHref(flat, { newSessionGoalId: goal.id })}#study-session-form`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="学习"
        description="管理学习目标与每次学习记录；累计时长与记录数由服务端聚合，删除记录后立即回落。"
      />

      <Card title="新建目标" description="标题与学科必填；状态由系统管理，创建后为「未开始」。">
        <GoalForm />
      </Card>

      <section className="space-y-3" aria-labelledby="learning-goals-heading">
        <h2 id="learning-goals-heading" className="text-ink text-base font-semibold">
          学习目标
        </h2>

        {goalQuery.success ? null : (
          <p role="status" className="text-warning text-sm">
            目标筛选参数不合法，已显示默认列表。
          </p>
        )}

        <FilterBar fields={goalFilterFields} initialValues={flat} />

        {goals.items.length === 0 ? (
          <EmptyState
            title="暂无学习目标"
            description={
              goals.meta.total === 0
                ? "还没有学习目标。用上面的「新建目标」立第一个目标。"
                : "当前筛选条件下没有匹配的目标，试试重置筛选。"
            }
          />
        ) : (
          <>
            <ul className="space-y-3">
              {goals.items.map((goal) => (
                <GoalRow key={goal.id} goal={goal} recordHref={recordHref(goal)} />
              ))}
            </ul>
            <GoalPager meta={goals.meta} pageHref={goalPageHref} />
          </>
        )}
      </section>

      <section id="study-session-form" className="scroll-mt-20">
        <Card
          title="新增学习记录"
          description="选所属目标、日期、时长与内容即可保存；时长会累计到目标上。"
        >
          <StudySessionForm
            key={defaultGoalId === "" ? "no-default-goal" : defaultGoalId}
            goals={goalOptions.items.map((goal) => ({
              id: goal.id,
              title: goal.title,
              status: goal.status,
            }))}
            todayLocalDate={todayLocalDate}
            defaultGoalId={defaultGoalId}
          />
        </Card>
      </section>

      <section className="space-y-3" aria-labelledby="learning-sessions-heading">
        <h2 id="learning-sessions-heading" className="text-ink text-base font-semibold">
          学习记录
        </h2>

        {sessionQuery.success ? null : (
          <p role="status" className="text-warning text-sm">
            记录筛选参数不合法，已显示默认列表。
          </p>
        )}

        <form
          method="get"
          action="/learning"
          className="border-border bg-surface grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* 原生 GET 表单会整串替换查询串，因此把目标筛选条件用 hidden 带过去 */}
          {flat.status === undefined ? null : (
            <input type="hidden" name="status" value={flat.status} />
          )}
          {flat.q === undefined ? null : <input type="hidden" name="q" value={flat.q} />}
          {flat.newSessionGoalId === undefined ? null : (
            <input type="hidden" name="newSessionGoalId" value={flat.newSessionGoalId} />
          )}

          <label className="block min-w-0 space-y-1">
            <span className="text-ink-subtle text-xs font-medium">按目标筛选</span>
            <Select name="goalId" defaultValue={flat.goalId ?? ""}>
              <option value="">全部</option>
              {goalOptions.items.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </Select>
          </label>

          <label className="block min-w-0 space-y-1">
            <span className="text-ink-subtle text-xs font-medium">记录开始日期</span>
            <Input type="date" name="fromLocalDate" defaultValue={flat.fromLocalDate ?? ""} />
          </label>

          <label className="block min-w-0 space-y-1">
            <span className="text-ink-subtle text-xs font-medium">记录截止日期</span>
            <Input type="date" name="toLocalDate" defaultValue={flat.toLocalDate ?? ""} />
          </label>

          <div className="flex items-end gap-2 lg:justify-end">
            <Button type="submit" className="min-w-24">
              筛选
            </Button>
            <Link
              href="/learning"
              className="border-border bg-surface text-ink inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
            >
              重置
            </Link>
          </div>
        </form>

        <DataTable
          columns={sessionColumns}
          rows={sessions.items}
          rowKey={(session) => session.id}
          caption="学习记录列表"
          meta={sessions.meta}
          pageHref={sessionPageHref}
          renderMobileCard={(session) => <StudySessionRow session={session} />}
          emptyState={
            <EmptyState
              title="暂无学习记录"
              description={
                sessions.meta.total === 0
                  ? "还没有学习记录。用上面的「新增学习记录」记下第一次学习。"
                  : "当前筛选条件下没有匹配的记录，试试重置筛选。"
              }
            />
          }
        />
      </section>
    </div>
  );
}
