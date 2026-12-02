"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson } from "@/lib/api/client";
import {
  DEFAULT_PROJECT_PHASES,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  projectPhaseLabel,
} from "@/modules/work/enums";

/**
 * 新建项目的最小表单（phase1-design.md §6.1 项目列表「+ 新建」）。
 *
 * 阶段是自定义字符串：`<datalist>` 只提供默认候选，不限制用户输入（冲突 C2）。
 * 计划日期暂不在表单里提供——`datetime-local` 不带时区偏移，必须由用户先确认
 * 时区偏好后再做正确的 UTC 转换，避免引入"差 8 小时"的经典错误。
 */
export function ProjectCreateForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [clientName, setClientName] = useState("");
  const [phase, setPhase] = useState("PRE_SALES");
  const [status, setStatus] = useState<string>("NOT_STARTED");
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

    const body: Record<string, string> = { name: name.trim(), phase: phase.trim(), status };
    const trimmedCode = code.trim();
    const trimmedClient = clientName.trim();
    if (trimmedCode !== "") {
      body.code = trimmedCode;
    }
    if (trimmedClient !== "") {
      body.clientName = trimmedClient;
    }

    const result = await postJson("/api/projects", body);
    setBusy(false);
    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      setError(result.message);
      return;
    }

    setName("");
    setCode("");
    setClientName("");
    setPhase("PRE_SALES");
    setStatus("NOT_STARTED");
    setMessage("项目已创建");
    router.refresh();
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
      <Field label="项目名称" required>
        {(control) => (
          <Input
            {...control}
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：华东区交付项目"
          />
        )}
      </Field>

      <Field label="项目代号" hint="可选，全局唯一">
        {(control) => (
          <Input
            {...control}
            value={code}
            maxLength={40}
            onChange={(event) => setCode(event.target.value)}
            placeholder="例如：HD-2026"
          />
        )}
      </Field>

      <Field label="客户名称" hint="可选">
        {(control) => (
          <Input
            {...control}
            value={clientName}
            maxLength={120}
            onChange={(event) => setClientName(event.target.value)}
          />
        )}
      </Field>

      <Field label="阶段" hint="可直接输入自定义阶段名">
        {(control) => (
          <>
            <Input
              {...control}
              value={phase}
              maxLength={50}
              list="project-phase-options"
              onChange={(event) => setPhase(event.target.value)}
            />
            <datalist id="project-phase-options">
              {DEFAULT_PROJECT_PHASES.map((value) => (
                <option key={value} value={value}>
                  {projectPhaseLabel(value)}
                </option>
              ))}
            </datalist>
          </>
        )}
      </Field>

      <Field label="状态">
        {(control) => (
          <Select {...control} value={status} onChange={(event) => setStatus(event.target.value)}>
            {PROJECT_STATUSES.filter((value) => value !== "ARCHIVED").map((value) => (
              <option key={value} value={value}>
                {PROJECT_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <div className="flex items-end gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建项目"}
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
