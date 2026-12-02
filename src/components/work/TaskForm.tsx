"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson } from "@/lib/api/client";
import { TASK_PRIORITIES, TASK_PRIORITY_LABELS } from "@/modules/work/enums";

export type TaskFormOption = { id: string; label: string };

/** 新建任务表单：日期用 `type="date"` 直接给 YYYY-MM-DD，服务端做时区转换。 */
export function TaskForm({
  projects,
  parentCandidates,
}: {
  projects: readonly TaskFormOption[];
  parentCandidates: readonly TaskFormOption[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [dueLocalDate, setDueLocalDate] = useState("");
  const [projectId, setProjectId] = useState("");
  const [parentTaskId, setParentTaskId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage("");
    setError("");

    const body: Record<string, string> = { title: title.trim(), priority };
    if (dueLocalDate !== "") body.dueLocalDate = dueLocalDate;
    if (projectId !== "") body.projectId = projectId;
    if (parentTaskId !== "") body.parentTaskId = parentTaskId;

    const result = await postJson("/api/tasks", body);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }

    setTitle("");
    setPriority("MEDIUM");
    setDueLocalDate("");
    setProjectId("");
    setParentTaskId("");
    setMessage("任务已创建");
    router.refresh();
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
      <Field label="任务标题" required>
        {(control) => (
          <Input
            {...control}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：完成验收材料"
          />
        )}
      </Field>

      <Field label="优先级">
        {(control) => (
          <Select {...control} value={priority} onChange={(event) => setPriority(event.target.value)}>
            {TASK_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {TASK_PRIORITY_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="截止日期" hint="按你在设置页选择的时区解释">
        {(control) => (
          <Input
            {...control}
            type="date"
            value={dueLocalDate}
            onChange={(event) => setDueLocalDate(event.target.value)}
          />
        )}
      </Field>

      <Field label="所属项目" hint="可选">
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

      <Field label="父任务" hint="可选，v0.1 只支持一层子任务">
        {(control) => (
          <Select {...control} value={parentTaskId} onChange={(event) => setParentTaskId(event.target.value)}>
            <option value="">顶级任务</option>
            {parentCandidates.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <div className="flex items-end gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建任务"}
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
