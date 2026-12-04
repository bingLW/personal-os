"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson, type FieldErrors } from "@/lib/api/client";
import type { LearningGoalStatus } from "@/modules/learning/schemas";
import { TEXTAREA_CLASS } from "./form-styles";

/**
 * 记录一条学习（T28）。
 *
 * - `goalId` 可以不选（学习记录允许不归属任何目标，`study_session.goalId` 可空）；
 *   选中的目标由目标行的「记一条学习」通过 URL 参数预选，不用客户端共享 state。
 * - 日期只传 `YYYY-MM-DD`；默认值是服务端按 owner 时区算好的今天，客户端不做推算。
 * - `durationMinutes` 是必填项；上下限与 schema 一致，作为原生约束（第二道防线）。
 * - 校验文案一律来自服务端 `fieldErrors`。
 */
export type StudySessionGoalOption = {
  id: string;
  title: string;
  status: LearningGoalStatus;
};

export type StudySessionFormProps = {
  goals: readonly StudySessionGoalOption[];
  /** 服务端按 owner 时区算好的今天（YYYY-MM-DD）。 */
  todayLocalDate: string;
  /** 预选目标（来自 URL 的 `newSessionGoalId`），为空表示不预选。 */
  defaultGoalId: string;
};

/** 与 `createStudySessionSchema` 保持一致的原生约束。 */
const DURATION_MIN = 1;
const DURATION_MAX = 1440;

export function StudySessionForm({
  goals,
  todayLocalDate,
  defaultGoalId,
}: StudySessionFormProps) {
  const router = useRouter();
  const [goalId, setGoalId] = useState(defaultGoalId);
  const [occurredLocalDate, setOccurredLocalDate] = useState(todayLocalDate);
  const [durationMinutes, setDurationMinutes] = useState("");
  const [content, setContent] = useState("");
  const [resource, setResource] = useState("");
  const [completionNote, setCompletionNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function reset(): void {
    setGoalId(defaultGoalId);
    setOccurredLocalDate(todayLocalDate);
    setDurationMinutes("");
    setContent("");
    setResource("");
    setCompletionNote("");
    setFieldErrors({});
    setFormError("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setMessage("");
    setFormError("");
    setFieldErrors({});

    const body: Record<string, unknown> = {
      occurredLocalDate,
      durationMinutes: Number(durationMinutes),
      content: content.trim(),
    };
    if (goalId !== "") {
      body.goalId = goalId;
    }
    if (resource.trim() !== "") {
      body.resource = resource.trim();
    }
    if (completionNote.trim() !== "") {
      body.completionNote = completionNote.trim();
    }

    setBusy(true);
    const result = await postJson("/api/learning/sessions", body);
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      if (result.fieldErrors !== undefined) {
        setFieldErrors(result.fieldErrors);
        return;
      }
      setFormError(result.message);
      return;
    }

    reset();
    setMessage("学习记录已添加");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="所属目标"
          hint="可不选；不归属任何目标的学习记录也算数"
          error={fieldErrors.goalId?.[0]}
        >
          {(control) => (
            <Select
              {...control}
              value={goalId}
              onChange={(event) => setGoalId(event.target.value)}
            >
              <option value="">不关联目标</option>
              {goals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.status === "ARCHIVED" ? `${goal.title}（已归档）` : goal.title}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="学习日期" required hint="按你在设置页选择的时区解释" error={fieldErrors.occurredLocalDate?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={occurredLocalDate}
              required
              onChange={(event) => setOccurredLocalDate(event.target.value)}
            />
          )}
        </Field>

        <Field label="时长（分钟）" required hint="必填，1–1440" error={fieldErrors.durationMinutes?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="number"
              inputMode="numeric"
              min={DURATION_MIN}
              max={DURATION_MAX}
              step={1}
              value={durationMinutes}
              required
              placeholder="例如：30"
              onChange={(event) => setDurationMinutes(event.target.value)}
            />
          )}
        </Field>

        <Field label="学习内容" required hint="一句话说清学了什么" error={fieldErrors.content?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={content}
              required
              maxLength={2000}
              placeholder="例如：复习 B+ 树与聚簇索引"
              onChange={(event) => setContent(event.target.value)}
            />
          )}
        </Field>
      </div>

      <details className="text-sm">
        <summary className="text-ink-muted flex min-h-11 cursor-pointer items-center text-xs">
          资源与完成说明（可选）
        </summary>
        <div className="space-y-3 pt-1">
          <Field label="资源" hint="可选，最多 500 字，例如书名或链接" error={fieldErrors.resource?.[0]}>
            {(control) => (
              <Input
                {...control}
                value={resource}
                maxLength={500}
                placeholder="例如：《高性能 MySQL》第 5 章"
                onChange={(event) => setResource(event.target.value)}
              />
            )}
          </Field>

          <Field label="完成说明" hint="可选，最多 1000 字" error={fieldErrors.completionNote?.[0]}>
            {(control) => (
              <textarea
                {...control}
                className={TEXTAREA_CLASS}
                value={completionNote}
                maxLength={1000}
                placeholder="学到了什么、卡在哪里…"
                onChange={(event) => setCompletionNote(event.target.value)}
              />
            )}
          </Field>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "保存中…" : "保存学习记录"}
        </Button>
        {message === "" ? null : (
          <p role="status" className="text-success text-sm">
            {message}
          </p>
        )}
        {formError === "" ? null : (
          <p role="alert" className="text-danger text-sm break-words">
            {formError}
          </p>
        )}
      </div>
    </form>
  );
}
