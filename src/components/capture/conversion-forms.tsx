"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { FieldErrors } from "@/lib/api/client";
import { isValidLocalDate } from "@/lib/dates";
import {
  RAID_TYPES,
  RAID_TYPE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  WORK_LOG_CATEGORIES,
  WORK_LOG_CATEGORY_LABELS,
} from "@/modules/work/enums";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";

/**
 * 转换目标的三个最小表单（phase1-design.md §3.6 / T22）。
 *
 * 设计原则：
 * - **只放必填 + 一个最常用的可选项**，其余留给目标页面后续编辑；对话框不是第二个详情页；
 * - 日期一律由用户「日期」输入 + owner 时区换算（`endOfLocalDayUtc` / `dueLocalDate`），
 *   **不用** `new Date("YYYY-MM-DD")`，也不读浏览器时区；
 * - 校验以后端 zod 为唯一事实源：这里只做"空值不发、格式明显错就不发"的最小拦截，
 *   错误文案用服务端返回的 `fieldErrors`；
 * - 原文只读：表单里预填的内容是**可编辑的副本**，`QuickCapture.rawText` 永不被改写。
 */
export type ProjectOption = { id: string; label: string };

export type ConversionFormProps = {
  /** 原 Capture 的原文，仅用于预填。 */
  rawText: string;
  /** 原 Capture 已关联的项目，作为默认值。 */
  defaultProjectId: string;
  projects: readonly ProjectOption[];
  /** owner 时区，日期换算用。 */
  timeZone: string;
  /** 服务端返回的字段级错误（键名就是各领域字段名）。 */
  fieldErrors: FieldErrors;
  busy: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
  onCancel: () => void;
};

/** 用原文首行做标题预填：标题上限 200 字，超长就截断，多行原文留在原文区。 */
export function titleFromRawText(rawText: string): string {
  const firstLine = rawText.split("\n", 1)[0] ?? "";
  return firstLine.trim().slice(0, 200);
}

function FormActions({
  busy,
  onCancel,
  label,
}: {
  busy: boolean;
  onCancel: () => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={busy} aria-busy={busy}>
        {busy ? "转换中…" : label}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
        关闭
      </Button>
    </div>
  );
}

/** 工作日志：正文预填原文，日期按 owner 时区换算成 UTC 时刻。 */
export function WorkLogConversionForm(props: ConversionFormProps) {
  const [content, setContent] = useState(props.rawText);
  const [category, setCategory] = useState<string>("GENERAL");
  const [projectId, setProjectId] = useState(props.defaultProjectId);
  const [occurredLocalDate, setOccurredLocalDate] = useState("");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const payload: Record<string, unknown> = { content, category };
    if (projectId !== "") payload.projectId = projectId;
    if (isValidLocalDate(occurredLocalDate)) {
      payload.occurredAt = endOfLocalDayUtc(occurredLocalDate, props.timeZone).toISOString();
    }
    props.onSubmit(payload);
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <Field label="日志内容" required error={props.fieldErrors.content?.[0]}>
        {(control) => (
          <textarea
            {...control}
            className="border-border bg-surface text-ink block min-h-24 w-full rounded-md border px-3 py-2 text-base focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger"
            value={content}
            maxLength={5000}
            onChange={(event) => setContent(event.target.value)}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="分类" error={props.fieldErrors.category?.[0]}>
          {(control) => (
            <Select
              {...control}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {WORK_LOG_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {WORK_LOG_CATEGORY_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="发生日期" hint="留空表示现在" error={props.fieldErrors.occurredAt?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={occurredLocalDate}
              onChange={(event) => setOccurredLocalDate(event.target.value)}
            />
          )}
        </Field>
      </div>

      <Field label="所属项目" hint="可选" error={props.fieldErrors.projectId?.[0]}>
        {(control) => (
          <Select
            {...control}
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">不关联项目</option>
            {props.projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <FormActions busy={props.busy} onCancel={props.onCancel} label="转为工作日志" />
    </form>
  );
}

/** 任务：标题取原文首行，到期日按「本地日期」提交，服务端换算成当地 23:59:59.999。 */
export function TaskConversionForm(props: ConversionFormProps) {
  const [title, setTitle] = useState(titleFromRawText(props.rawText));
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [projectId, setProjectId] = useState(props.defaultProjectId);
  const [dueLocalDate, setDueLocalDate] = useState("");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const payload: Record<string, unknown> = { title, priority };
    if (projectId !== "") payload.projectId = projectId;
    if (isValidLocalDate(dueLocalDate)) payload.dueLocalDate = dueLocalDate;
    props.onSubmit(payload);
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <Field label="任务标题" required hint="默认取原文首行，可修改" error={props.fieldErrors.title?.[0]}>
        {(control) => (
          <Input
            {...control}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="优先级" error={props.fieldErrors.priority?.[0]}>
          {(control) => (
            <Select
              {...control}
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              {TASK_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {TASK_PRIORITY_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="到期日" hint="按你的时区算到当天 23:59" error={props.fieldErrors.dueLocalDate?.[0]}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={dueLocalDate}
              onChange={(event) => setDueLocalDate(event.target.value)}
            />
          )}
        </Field>
      </div>

      <Field label="所属项目" hint="可选" error={props.fieldErrors.projectId?.[0]}>
        {(control) => (
          <Select
            {...control}
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">不关联项目</option>
            {props.projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <FormActions busy={props.busy} onCancel={props.onCancel} label="转为任务" />
    </form>
  );
}

/** RAID：类型 + 标题 + 严重度。RISK 的评分调整留在 RAID 页面做，不塞进转换对话框。 */
export function RaidConversionForm(props: ConversionFormProps) {
  const [type, setType] = useState<string>("RISK");
  const [title, setTitle] = useState(titleFromRawText(props.rawText));
  const [severity, setSeverity] = useState<string>("MEDIUM");
  const [projectId, setProjectId] = useState(props.defaultProjectId);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const payload: Record<string, unknown> = { type, title, severity };
    if (projectId !== "") payload.projectId = projectId;
    props.onSubmit(payload);
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <Field label="标题" required hint="默认取原文首行，可修改" error={props.fieldErrors.title?.[0]}>
        {(control) => (
          <Input
            {...control}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="类型" error={props.fieldErrors.type?.[0]}>
          {(control) => (
            <Select {...control} value={type} onChange={(event) => setType(event.target.value)}>
              {RAID_TYPES.map((value) => (
                <option key={value} value={value}>
                  {RAID_TYPE_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="严重度" error={props.fieldErrors.severity?.[0]}>
          {(control) => (
            <Select
              {...control}
              value={severity}
              onChange={(event) => setSeverity(event.target.value)}
            >
              {SEVERITIES.map((value) => (
                <option key={value} value={value}>
                  {SEVERITY_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <Field label="所属项目" hint="可选" error={props.fieldErrors.projectId?.[0]}>
        {(control) => (
          <Select
            {...control}
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">不关联项目</option>
            {props.projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <FormActions busy={props.busy} onCancel={props.onCancel} label="转为 RAID 条目" />
    </form>
  );
}
