"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { patchJson, postJson, type FieldErrors } from "@/lib/api/client";
import { isValidLocalDate } from "@/lib/dates";
import type { MilestoneDto } from "@/modules/work/dto/milestone";
import { MILESTONE_STATUS_LABELS, type MilestoneStatus } from "@/modules/work/enums";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";

const STATUS_TONES: Record<MilestoneStatus, StatusTone> = {
  NOT_STARTED: "neutral",
  IN_PROGRESS: "info",
  ACHIEVED: "success",
  DELAYED: "danger",
  CANCELLED: "warning",
};

function MilestoneStatusBadge({ status }: { status: string }) {
  const typed = status as MilestoneStatus;
  return <StatusBadge tone={STATUS_TONES[typed] ?? "neutral"}>{MILESTONE_STATUS_LABELS[typed] ?? status}</StatusBadge>;
}

function MilestoneActions({ milestone, timeZone }: { milestone: MilestoneDto; timeZone: string }) {
  const router = useRouter();
  const [forecastLocalDate, setForecastLocalDate] = useState(milestone.forecastLocalDate ?? "");
  const [completedLocalDate, setCompletedLocalDate] = useState(milestone.completedLocalDate ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function toIso(localDate: string): string | null {
    return isValidLocalDate(localDate) ? endOfLocalDayUtc(localDate, timeZone).toISOString() : null;
  }

  async function saveForecast(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    const forecastAt = toIso(forecastLocalDate);
    if (forecastAt === null) {
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    setFieldErrors({});
    const result = await patchJson(`/api/milestones/${milestone.id}`, { forecastAt });
    setBusy(false);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }
    setMessage("预测日期已更新，计划日期未变");
    router.refresh();
  }

  async function markAchieved(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    const completedAt = completedLocalDate === "" ? undefined : toIso(completedLocalDate);
    setBusy(true);
    setError("");
    setMessage("");
    setFieldErrors({});
    const result = await postJson(
      `/api/milestones/${milestone.id}/complete`,
      completedAt === undefined ? {} : { completedAt },
    );
    setBusy(false);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }
    setMessage("已标记为达成");
    router.refresh();
  }

  return (
    <details className="relative">
      <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-xs">
        调整 / 达成
      </summary>
      <div className="border-border bg-surface mt-2 w-[min(22rem,calc(100vw-4rem))] max-w-full space-y-4 rounded-lg border p-3">
        <form className="space-y-2" onSubmit={saveForecast}>
          <Field label="预测日期" hint="只写预测，不覆盖计划" error={fieldErrors.forecastAt?.[0]}>
            {(control) => (
              <Input
                {...control}
                type="date"
                value={forecastLocalDate}
                onChange={(event) => setForecastLocalDate(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" disabled={busy} aria-busy={busy} className="w-full">
            保存预测
          </Button>
        </form>

        {milestone.status === "ACHIEVED" ? null : (
          <form className="space-y-2 border-t border-border pt-3" onSubmit={markAchieved}>
            <Field label="实际完成日" hint="留空表示现在；不改动计划/预测" error={fieldErrors.completedAt?.[0]}>
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  value={completedLocalDate}
                  onChange={(event) => setCompletedLocalDate(event.target.value)}
                />
              )}
            </Field>
            <Button type="submit" variant="secondary" disabled={busy} aria-busy={busy} className="w-full">
              标记达成
            </Button>
          </form>
        )}

        {message === "" ? null : (
          <p role="status" className="text-success text-xs">
            {message}
          </p>
        )}
        {error === "" ? null : (
          <p role="alert" className="text-danger text-xs">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}

export type MilestoneRowProps = {
  milestone: MilestoneDto;
  timeZone: string;
  variant?: "title" | "actions" | "card";
  projectName?: string | null;
};

/** 里程碑的表格单元 / 移动卡片；三日期一律用服务端派生的 `xxxLocalDate`。 */
export function MilestoneRow({
  milestone,
  timeZone,
  variant = "title",
  projectName = null,
}: MilestoneRowProps) {
  if (variant === "actions") {
    return <MilestoneActions milestone={milestone} timeZone={timeZone} />;
  }

  if (variant === "card") {
    return (
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-ink min-w-0 break-words font-medium">{milestone.name}</p>
          <MilestoneStatusBadge status={milestone.status} />
        </div>
        <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt>项目</dt>
          <dd className="text-ink min-w-0 break-words">{projectName ?? "—"}</dd>
          <dt>计划</dt>
          <dd className="text-ink">{milestone.plannedLocalDate ?? "—"}</dd>
          <dt>预测</dt>
          <dd className="text-ink">{milestone.forecastLocalDate ?? "—"}</dd>
          <dt>实际</dt>
          <dd className="text-ink">{milestone.completedLocalDate ?? "—"}</dd>
        </dl>
        <MilestoneActions milestone={milestone} timeZone={timeZone} />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-ink break-words font-medium">{milestone.name}</p>
      <MilestoneStatusBadge status={milestone.status} />
    </div>
  );
}
