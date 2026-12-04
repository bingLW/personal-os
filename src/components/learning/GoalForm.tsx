"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { postJson, type FieldErrors } from "@/lib/api/client";
import { TEXTAREA_CLASS } from "./form-styles";

/**
 * 新建学习目标（T28）。
 *
 * - 只有 `title` / `subject` 必填，`status` 由服务端默认写成 `NOT_STARTED`
 *   （表单**不提供**状态选择：状态只能走 `/status` 端点，否则会绕过状态机与审计）。
 * - 日期用原生 `type="date"` 直接给 `YYYY-MM-DD`，不在客户端做时区换算。
 * - 校验文案一律来自服务端 `fieldErrors`，前端只用原生 `required` / `maxLength`
 *   做第二道防线（HANDOFF §8.3）。
 */
export function GoalForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [startLocalDate, setStartLocalDate] = useState("");
  const [targetLocalDate, setTargetLocalDate] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function reset(): void {
    setTitle("");
    setSubject("");
    setDescription("");
    setStartLocalDate("");
    setTargetLocalDate("");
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

    const body: Record<string, unknown> = { title: title.trim(), subject: subject.trim() };
    if (description.trim() !== "") {
      body.description = description.trim();
    }
    if (startLocalDate !== "") {
      body.startLocalDate = startLocalDate;
    }
    if (targetLocalDate !== "") {
      body.targetLocalDate = targetLocalDate;
    }

    setBusy(true);
    const result = await postJson("/api/learning/goals", body);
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
    setMessage("目标已创建");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="目标标题" required error={fieldErrors.title?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={title}
              required
              maxLength={200}
              placeholder="例如：读懂《SQL 反模式》"
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>

        <Field
          label="学科 / 主题"
          required
          hint="用于筛选，例如：数据库、英语"
          error={fieldErrors.subject?.[0]}
        >
          {(control) => (
            <Input
              {...control}
              value={subject}
              required
              maxLength={100}
              placeholder="例如：数据库"
              onChange={(event) => setSubject(event.target.value)}
            />
          )}
        </Field>

        <Field label="开始日期" hint="可选，按你在设置页选择的时区解释" error={fieldErrors.startLocalDate?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={startLocalDate}
              onChange={(event) => setStartLocalDate(event.target.value)}
            />
          )}
        </Field>

        <Field label="目标日期" hint="可选，计划完成的那一天" error={fieldErrors.targetLocalDate?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={targetLocalDate}
              onChange={(event) => setTargetLocalDate(event.target.value)}
            />
          )}
        </Field>
      </div>

      <details className="text-sm">
        <summary className="text-ink-muted flex min-h-11 cursor-pointer items-center text-xs">
          说明（可选）
        </summary>
        <div className="pt-1">
          <Field label="说明" hint="可选，最多 4000 字" error={fieldErrors.description?.[0]}>
            {(control) => (
              <textarea
                {...control}
                className={TEXTAREA_CLASS}
                value={description}
                maxLength={4000}
                placeholder="为什么立这个目标？怎么算完成？"
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建目标"}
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
