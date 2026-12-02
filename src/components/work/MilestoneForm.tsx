"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson, type FieldErrors } from "@/lib/api/client";
import { isValidLocalDate } from "@/lib/dates";
import {
  MILESTONE_STATUSES,
  MILESTONE_STATUS_LABELS,
} from "@/modules/work/enums";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";

type ProjectOption = { id: string; label: string };

/**
 * 新建里程碑。
 *
 * 三个日期都是独立的 `type="date"` 输入：复用 `endOfLocalDayUtc` 按用户时区把当天
 * 23:59:59.999 转成带时区的 ISO 时刻交给服务端。`completedAt` 不在这里写入，
 * 只能通过行内的「标记达成」操作写。
 * 校验文案全部来自服务端 `fieldErrors`，前端不自带一套 zod。
 */
export function MilestoneForm({
  projects,
  timeZone,
  initialProjectId = "",
}: {
  projects: readonly ProjectOption[];
  timeZone: string;
  initialProjectId?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [status, setStatus] = useState<string>("NOT_STARTED");
  const [plannedLocalDate, setPlannedLocalDate] = useState("");
  const [forecastLocalDate, setForecastLocalDate] = useState("");
  const [description, setDescription] = useState("");
  const [acceptanceCriteria, setAcceptanceCriteria] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function toIso(localDate: string): string | null {
    return isValidLocalDate(localDate) ? endOfLocalDayUtc(localDate, timeZone).toISOString() : null;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    setError("");
    setFieldErrors({});

    const body: Record<string, unknown> = { name: name.trim(), projectId, status };
    const plannedAt = toIso(plannedLocalDate);
    const forecastAt = toIso(forecastLocalDate);
    if (plannedAt !== null) body.plannedAt = plannedAt;
    if (forecastAt !== null) body.forecastAt = forecastAt;
    if (description.trim() !== "") body.description = description.trim();
    if (acceptanceCriteria.trim() !== "") body.acceptanceCriteria = acceptanceCriteria.trim();

    const result = await postJson("/api/milestones", body);
    setBusy(false);
    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }

    setName("");
    setPlannedLocalDate("");
    setForecastLocalDate("");
    setDescription("");
    setAcceptanceCriteria("");
    setMessage("里程碑已创建");
    router.refresh();
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
      <Field label="里程碑名称" required error={fieldErrors.name?.[0]}>
        {(control) => (
          <Input
            {...control}
            value={name}
            maxLength={200}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：一期验收完成"
          />
        )}
      </Field>

      <Field label="所属项目" required error={fieldErrors.projectId?.[0]}>
        {(control) => (
          <Select {...control} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">请选择项目</option>
            {projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="状态">
        {(control) => (
          <Select {...control} value={status} onChange={(event) => setStatus(event.target.value)}>
            {MILESTONE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {MILESTONE_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="计划日期" hint="按你的时区解释，可留空" error={fieldErrors.plannedAt?.[0]}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={plannedLocalDate}
            onChange={(event) => setPlannedLocalDate(event.target.value)}
          />
        )}
      </Field>

      <Field label="预测日期" hint="独立于计划日期，修改不会覆盖计划" error={fieldErrors.forecastAt?.[0]}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={forecastLocalDate}
            onChange={(event) => setForecastLocalDate(event.target.value)}
          />
        )}
      </Field>

      <div className="sm:col-span-2">
        <Field label="描述" hint="可选" error={fieldErrors.description?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={description}
              maxLength={4000}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
      </div>

      <div className="sm:col-span-2">
        <Field label="验收标准" hint="可选" error={fieldErrors.acceptanceCriteria?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={acceptanceCriteria}
              maxLength={2000}
              onChange={(event) => setAcceptanceCriteria(event.target.value)}
            />
          )}
        </Field>
      </div>

      <p className="text-ink-subtle text-xs sm:col-span-2">
        实际完成日期不在此处填写；创建后通过列表行内的「标记达成」单独写入，不影响计划与预测。
      </p>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建里程碑"}
        </Button>
        {message === "" ? null : (
          <p role="status" className="text-success text-sm">
            {message}
          </p>
        )}
        {error === "" ? null : (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
