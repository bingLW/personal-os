"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { patchJson, postJson, type FieldErrors } from "@/lib/api/client";
import {
  LIKELIHOODS,
  LIKELIHOOD_LABELS,
  RAID_STATUS_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  type RaidStatus,
} from "@/modules/work/enums";
import type { RaidItemDto } from "@/modules/work/dto/raid";
import { INVALID_RISK_SCORE_HINT, parseRiskScoreOverride } from "./RaidForm";
import { RaidTypeBadge } from "./RaidTypeBadge";
import { RiskScoreBadge } from "./RiskScoreBadge";

const TEXTAREA_CLASS =
  "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-20 w-full rounded-md border px-3 py-2 text-sm focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger";

const STATUS_TONES: Record<RaidStatus, StatusTone> = {
  OPEN: "warning",
  IN_PROGRESS: "info",
  WAITING_EXTERNAL: "warning",
  MITIGATED: "info",
  CLOSED: "success",
  ACCEPTED: "neutral",
};

export function RaidStatusBadge({ status }: { status: string }) {
  const typed = status as RaidStatus;
  return <StatusBadge tone={STATUS_TONES[typed] ?? "neutral"}>{RAID_STATUS_LABELS[typed] ?? status}</StatusBadge>;
}

function RaidActions({ item }: { item: RaidItemDto }) {
  const router = useRouter();
  const [severity, setSeverity] = useState<string>(item.severity ?? "MEDIUM");
  const [likelihood, setLikelihood] = useState<string>(item.likelihood ?? "MEDIUM");
  const [riskScoreOverride, setRiskScoreOverride] = useState(
    item.riskScoreOverride === null ? "" : String(item.riskScoreOverride),
  );
  const [closureNote, setClosureNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const isRisk = item.type === "RISK";
  const isClosed = item.status === "CLOSED";

  async function saveBasis(event: React.FormEvent<HTMLFormElement>): Promise<void> {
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
    const body: Record<string, unknown> = { severity };
    if (isRisk) {
      body.likelihood = likelihood;
    }
    // 留空表示不改动人工评分（PATCH 局部更新；updateRaidSchema 不接受 null）。
    if (override.value !== null) body.riskScoreOverride = override.value;
    setBusy(true);
    setError("");
    setMessage("");
    setFieldErrors({});
    const result = await patchJson(`/api/raid/${item.id}`, body);
    setBusy(false);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }
    setMessage("评分依据已更新");
    router.refresh();
  }

  async function closeItem(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    setFieldErrors({});
    const result = await postJson(`/api/raid/${item.id}/close`, { closureNote });
    setBusy(false);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }
    setClosureNote("");
    setMessage("已关闭");
    router.refresh();
  }

  return (
    <details className="min-w-0">
      <summary className="border-border bg-surface text-ink inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-xs">
        {isClosed ? "查看" : "调整 / 关闭"}
      </summary>
      <div className="border-border bg-surface mt-2 w-[min(22rem,calc(100vw-4rem))] max-w-full space-y-4 rounded-lg border p-3">
        {isClosed ? null : (
          <form className="space-y-2" onSubmit={saveBasis}>
            <p className="text-ink-subtle text-xs">调整严重度 / 可能性，或设置 1–12 的人工评分</p>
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
            {isRisk ? (
              <Field label="可能性" error={fieldErrors.likelihood?.[0]}>
                {(control) => (
                  <Select {...control} value={likelihood} onChange={(event) => setLikelihood(event.target.value)}>
                    {LIKELIHOODS.map((value) => (
                      <option key={value} value={value}>
                        {LIKELIHOOD_LABELS[value]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            {isRisk ? (
              <Field
                label="人工评分（可选，1–12）"
                hint="留空表示不改动当前人工评分；填了则以人工评分为最终分，basis 注明人工调整并保留公式分。"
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
                  />
                )}
              </Field>
            ) : null}
            <Button type="submit" disabled={busy} aria-busy={busy} className="w-full">
              保存依据
            </Button>
          </form>
        )}

        {isClosed ? null : (
          <form className="space-y-2 border-t border-border pt-3" onSubmit={closeItem}>
            <Field label="关闭说明" required hint="必填，服务端会校验" error={fieldErrors.closureNote?.[0]}>
              {(control) => (
                <textarea
                  {...control}
                  className={TEXTAREA_CLASS}
                  value={closureNote}
                  maxLength={2000}
                  onChange={(event) => setClosureNote(event.target.value)}
                  placeholder="写明处理结果或接受理由"
                />
              )}
            </Field>
            <Button type="submit" variant="secondary" disabled={busy} aria-busy={busy} className="w-full">
              关闭 RAID
            </Button>
          </form>
        )}

        {item.closureNote === null ? null : (
          <p className="text-ink-muted break-words text-xs">关闭说明：{item.closureNote}</p>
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

export type RaidRowProps = {
  item: RaidItemDto;
  variant?: "title" | "actions" | "card";
  projectName?: string | null;
};

/** RAID 的表格单元 / 移动卡片；风险分数与依据只由服务端 DTO 提供。 */
export function RaidRow({ item, variant = "title", projectName = null }: RaidRowProps) {
  if (variant === "actions") {
    return <RaidActions item={item} />;
  }

  if (variant === "card") {
    return (
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-ink min-w-0 break-words font-medium">{item.title}</p>
          <div className="flex flex-wrap items-center gap-1">
            <RaidTypeBadge type={item.type} />
            <RaidStatusBadge status={item.status} />
          </div>
        </div>
        <dl className="text-ink-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt>项目</dt>
          <dd className="text-ink min-w-0 break-words">{projectName ?? "—"}</dd>
          <dt>严重度</dt>
          <dd className="text-ink">
            {item.severity === null ? "—" : SEVERITY_LABELS[item.severity]}
          </dd>
          <dt>评分 / 依据</dt>
          <dd className="text-ink min-w-0">
            <RiskScoreBadge risk={item.risk} />
          </dd>
          <dt>责任方</dt>
          <dd className="text-ink min-w-0 break-words">{item.ownerLabel ?? "—"}</dd>
          <dt>目标日</dt>
          <dd className="text-ink">{item.targetResolutionLocalDate ?? "—"}</dd>
        </dl>
        <RaidActions item={item} />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-ink break-words font-medium">{item.title}</p>
      <RaidTypeBadge type={item.type} />
    </div>
  );
}
