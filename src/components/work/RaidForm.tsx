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

export type RiskScoreOverrideInput =
  | { valid: true; value: number | null }
  | { valid: false };

/**
 * 人工评分输入的前端基础数值约束：空值表示不提交；非空必须是 1–12 的整数。
 * 业务校验仍以服务端 zod 为唯一事实源，这里只挡住明显非法的基本类型。
 */
export function parseRiskScoreOverride(raw: string): RiskScoreOverrideInput {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { valid: true, value: null };
  }
  const value = Number(trimmed);
  return Number.isInteger(value) && value >= 1 && value <= 12
    ? { valid: true, value }
    : { valid: false };
}

export const INVALID_RISK_SCORE_HINT = "人工评分必须是 1–12 的整数，或留空";

/**
 * 新建 RAID。
 *
 * 风险分默认由严重度 × 可能性算出；代码已拍板支持人工覆盖（schema 的
 * riskScoreOverride，1–12），因此 RISK 表单提供人工评分输入，最终 score / band /
 * basis 一律由服务端 DTO 计算并展示。非 RISK 不渲染 likelihood / 人工评分，
 * 也不把它们写进请求体。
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
  const [riskScoreOverride, setRiskScoreOverride] = useState("");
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
    const override = isRisk
      ? parseRiskScoreOverride(riskScoreOverride)
      : ({ valid: true, value: null } as const);
    if (!override.valid) {
      setMessage("");
      setFieldErrors({});
      setError(INVALID_RISK_SCORE_HINT);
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
    if (override.value !== null) body.riskScoreOverride = override.value;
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
    setRiskScoreOverride("");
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

      {isRisk ? (
        <Field
          label="人工评分（可选，1–12）"
          hint="留空则按严重度 × 可能性计算；填了则以人工评分为最终分，basis 会注明人工调整并保留公式分。"
          error={fieldErrors.riskScoreOverride?.[0]}
        >
          {(control) => (
            <Input
              {...control}
              type="number"
              min={1}
              max={12}
              step={1}
              value={riskScoreOverride}
              onChange={(event) => setRiskScoreOverride(event.target.value)}
              placeholder="例如：8"
            />
          )}
        </Field>
      ) : null}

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
        人工评分留空则按严重度 × 可能性计算；填了则以人工评分为最终分，basis 会注明人工调整并保留公式分。最终分数与档位由服务端计算，其它三类不显示评分。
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
