"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson, type FieldErrors } from "@/lib/api/client";
import { isValidLocalDate, localTimeToUtc } from "@/lib/dates";
import {
  LIKELIHOODS,
  LIKELIHOOD_LABELS,
  RAID_TYPES,
  RAID_TYPE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
} from "@/modules/work/enums";

type ProjectOption = { id: string; label: string };

/**
 * 新建 RAID。
 *
 * 冲突 C1：界面**没有**风险分数输入框。分数只能由严重度 × 可能性算出，
 * 想调分就调这两项；`basis` 由服务端 DTO 给出并在列表中展示。
 * 非 RISK 不渲染 likelihood，也不把它写进请求体。
 */
export function RaidForm({
  projects,
  timeZone,
  initialProjectId = "",
}: {
  projects: readonly ProjectOption[];
  timeZone: string;
  initialProjectId?: string;
}) {
  const router = useRouter();
  const [type, setType] = useState<string>("RISK");
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [severity, setSeverity] = useState<string>("MEDIUM");
  const [likelihood, setLikelihood] = useState<string>("MEDIUM");
  const [ownerLabel, setOwnerLabel] = useState("");
  const [targetLocalDate, setTargetLocalDate] = useState("");
  const [description, setDescription] = useState("");
  const [mitigation, setMitigation] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const isRisk = type === "RISK";

  function toIso(localDate: string): string | null {
    return isValidLocalDate(localDate) ? localTimeToUtc(localDate, 0, timeZone).toISOString() : null;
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

    const body: Record<string, unknown> = { type, title: title.trim() };
    if (projectId !== "") body.projectId = projectId;
    if (severity !== "") body.severity = severity;
    if (isRisk && likelihood !== "") body.likelihood = likelihood;
    if (ownerLabel.trim() !== "") body.ownerLabel = ownerLabel.trim();
    const targetResolutionAt = toIso(targetLocalDate);
    if (targetResolutionAt !== null) body.targetResolutionAt = targetResolutionAt;
    if (description.trim() !== "") body.description = description.trim();
    if (mitigation.trim() !== "") body.mitigation = mitigation.trim();

    const result = await postJson("/api/raid", body);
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

    setTitle("");
    setOwnerLabel("");
    setTargetLocalDate("");
    setDescription("");
    setMitigation("");
    setMessage("RAID 记录已创建");
    router.refresh();
  }

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit}>
      <Field label="类型" required>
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

      <Field label="标题" required error={fieldErrors.title?.[0]}>
        {(control) => (
          <Input
            {...control}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：供应商交付延期"
          />
        )}
      </Field>

      <Field label="关联项目" hint="可选" error={fieldErrors.projectId?.[0]}>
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

      <Field label="严重度" error={fieldErrors.severity?.[0]}>
        {(control) => (
          <Select {...control} value={severity} onChange={(event) => setSeverity(event.target.value)}>
            {SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {SEVERITY_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field
        label="可能性"
        hint={isRisk ? "仅风险评分使用" : "只有「风险」类型才有可能性与评分"}
        error={fieldErrors.likelihood?.[0]}
      >
        {(control) => (
          <Select
            {...control}
            value={isRisk ? likelihood : ""}
            disabled={!isRisk}
            onChange={(event) => setLikelihood(event.target.value)}
          >
            {isRisk ? (
              LIKELIHOODS.map((value) => (
                <option key={value} value={value}>
                  {LIKELIHOOD_LABELS[value]}
                </option>
              ))
            ) : (
              <option value="">不适用</option>
            )}
          </Select>
        )}
      </Field>

      <Field label="责任方" hint="可选" error={fieldErrors.ownerLabel?.[0]}>
        {(control) => (
          <Input
            {...control}
            value={ownerLabel}
            maxLength={80}
            onChange={(event) => setOwnerLabel(event.target.value)}
            placeholder="例如：张三 / 供应商"
          />
        )}
      </Field>

      <Field label="目标解决日" hint="按你的时区解释，可留空" error={fieldErrors.targetResolutionAt?.[0]}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={targetLocalDate}
            onChange={(event) => setTargetLocalDate(event.target.value)}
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
        <Field label="应对措施" hint="可选" error={fieldErrors.mitigation?.[0]}>
          {(control) => (
            <Input
              {...control}
              value={mitigation}
              maxLength={4000}
              onChange={(event) => setMitigation(event.target.value)}
            />
          )}
        </Field>
      </div>

      <p className="text-ink-subtle text-xs sm:col-span-2">
        风险评分 = 严重度 × 可能性。没有分数输入框：调整评分依据即调整评分；评分公式与依据由服务端计算后展示。
      </p>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "创建中…" : "创建 RAID"}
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
