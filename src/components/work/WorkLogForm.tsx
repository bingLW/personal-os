"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { patchJson, postJson, type FieldErrors } from "@/lib/api/client";
import { isValidLocalDate, localTimeToUtc, toLocalDate } from "@/lib/dates";
import {
  WORK_LOG_CATEGORIES,
  WORK_LOG_CATEGORY_LABELS,
} from "@/modules/work/enums";
import type { WorkLogDto } from "@/modules/work/dto/work-log";

type ProjectOption = { id: string; label: string };

const TEXTAREA_CLASS =
  "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-24 w-full rounded-md border px-3 py-2 text-base focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-60";

/**
 * 新建 / 编辑工作日志。
 *
 * 编辑时沿用同一表单但走 PATCH；服务端保留原文可追溯。
 * 本组件**没有删除按钮**——Phase 1 不提供 DELETE 端点（冲突 C4）。
 */
export function WorkLogForm({
  projects,
  timeZone,
  initialProjectId = "",
  existing,
}: {
  projects: readonly ProjectOption[];
  timeZone: string;
  initialProjectId?: string;
  existing?: WorkLogDto;
}) {
  const router = useRouter();
  const [content, setContent] = useState(existing?.content ?? "");
  const [projectId, setProjectId] = useState(existing?.projectId ?? initialProjectId);
  const [category, setCategory] = useState<string>(existing?.category ?? "GENERAL");
  const [occurredLocalDate, setOccurredLocalDate] = useState(
    existing === undefined ? "" : toLocalDate(new Date(existing.occurredAt), timeZone),
  );
  const [outcome, setOutcome] = useState(existing?.outcome ?? "");
  const [blocker, setBlocker] = useState(existing?.blocker ?? "");
  const [nextAction, setNextAction] = useState(existing?.nextAction ?? "");
  const [durationMinutes, setDurationMinutes] = useState(
    existing?.durationMinutes === null || existing?.durationMinutes === undefined
      ? ""
      : String(existing.durationMinutes),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    setError("");
    setFieldErrors({});

    const body: Record<string, unknown> = { content: content.trim(), category };
    if (projectId !== "") body.projectId = projectId;
    if (isValidLocalDate(occurredLocalDate)) {
      body.occurredAt = localTimeToUtc(occurredLocalDate, 0, timeZone).toISOString();
    }
    if (outcome.trim() !== "") body.outcome = outcome.trim();
    if (blocker.trim() !== "") body.blocker = blocker.trim();
    if (nextAction.trim() !== "") body.nextAction = nextAction.trim();
    const minutes = Number(durationMinutes);
    if (durationMinutes.trim() !== "" && Number.isInteger(minutes)) {
      body.durationMinutes = minutes;
    }

    const result =
      existing === undefined
        ? await postJson("/api/work-logs", body)
        : await patchJson(`/api/work-logs/${existing.id}`, body);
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

    if (existing === undefined) {
      setContent("");
      setOutcome("");
      setBlocker("");
      setNextAction("");
      setOccurredLocalDate("");
      setDurationMinutes("");
    }
    setMessage(existing === undefined ? "工作日志已保存" : "修改已保存");
    router.refresh();
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
      <div className="sm:col-span-2">
        <Field label="日志原文" required error={fieldErrors.content?.[0]}>
          {(control) => (
            <textarea
              {...control}
              className={TEXTAREA_CLASS}
              value={content}
              maxLength={5000}
              onChange={(event) => setContent(event.target.value)}
              placeholder="今天做了什么？原文会被完整保留。"
            />
          )}
        </Field>
      </div>

      <Field label="发生日期" hint="按你的时区解释，留空表示现在" error={fieldErrors.occurredAt?.[0]}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={occurredLocalDate}
            onChange={(event) => setOccurredLocalDate(event.target.value)}
          />
        )}
      </Field>

      <Field label="分类" error={fieldErrors.category?.[0]}>
        {(control) => (
          <Select {...control} value={category} onChange={(event) => setCategory(event.target.value)}>
            {WORK_LOG_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {WORK_LOG_CATEGORY_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="所属项目" hint="可选" error={fieldErrors.projectId?.[0]}>
        {(control) => (
          <Select {...control} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">不关联项目</option>
            {projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="用时（分钟）" hint="可选，整数" error={fieldErrors.durationMinutes?.[0]}>
        {(control) => (
          <Input
            {...control}
            type="number"
            min={0}
            max={100000}
            step={1}
            value={durationMinutes}
            onChange={(event) => setDurationMinutes(event.target.value)}
          />
        )}
      </Field>

      <Field label="结果" hint="可选" error={fieldErrors.outcome?.[0]}>
        {(control) => (
          <Input {...control} value={outcome} maxLength={2000} onChange={(event) => setOutcome(event.target.value)} />
        )}
      </Field>

      <Field label="阻碍" hint="可选" error={fieldErrors.blocker?.[0]}>
        {(control) => (
          <Input {...control} value={blocker} maxLength={2000} onChange={(event) => setBlocker(event.target.value)} />
        )}
      </Field>

      <div className="sm:col-span-2">
        <Field label="下一步" hint="可选" error={fieldErrors.nextAction?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={nextAction}
              maxLength={2000}
              onChange={(event) => setNextAction(event.target.value)}
            />
          )}
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "保存中…" : existing === undefined ? "保存日志" : "保存修改"}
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
