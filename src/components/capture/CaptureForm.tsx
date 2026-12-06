"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { postJson, type FieldErrors } from "@/lib/api/client";
import { isValidLocalDate } from "@/lib/dates";
import { enqueueOfflineCapture } from "@/lib/offline/sync-client";
import {
  CAPTURE_DOMAIN_LABELS,
  CAPTURE_DOMAINS,
  type CaptureDomain,
} from "@/modules/work/enums";
import { endOfLocalDayUtc } from "@/modules/work/rules/task-overdue";

type ProjectOption = { id: string; label: string };

const TEXTAREA_CLASS =
  "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-28 w-full resize-y rounded-md border px-3 py-2 text-base focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger";

/**
 * 低摩擦快速记录：进入页面即聚焦原文；原文逐字提交，不 trim、不改写。
 *
 * 幂等键 `clientCaptureId` 由浏览器 `crypto.randomUUID()` 生成，每个草稿只生成一次，
 * 失败重试沿用同一个键；只有成功保存重置表单后才会在下一次提交生成新键。
 *
 * 离线语义（phase3-design.md P3-D3）：先请求服务端，只有网络层失败（`status === 0`）
 * 才把同一条草稿暂存到本机队列；服务端校验错误（4xx）照常提示，绝不入队。
 */
export function CaptureForm({
  projects,
  timeZone,
}: {
  projects: readonly ProjectOption[];
  timeZone: string;
}) {
  const router = useRouter();
  const clientCaptureIdRef = useRef("");
  const [rawText, setRawText] = useState("");
  const [domain, setDomain] = useState<string>("UNCLASSIFIED");
  const [projectId, setProjectId] = useState("");
  const [occurredLocalDate, setOccurredLocalDate] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function ensureClientCaptureId(): string {
    if (clientCaptureIdRef.current === "") {
      clientCaptureIdRef.current = crypto.randomUUID();
    }
    return clientCaptureIdRef.current;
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

    // 离线时请求未必能到达服务端，空原文必须在本地拦下，避免入队一条永远同步不过去的记录。
    if (rawText === "") {
      setBusy(false);
      setFieldErrors({ rawText: ["原文不能为空"] });
      return;
    }

    const clientCaptureId = ensureClientCaptureId();
    const occurredAt = isValidLocalDate(occurredLocalDate)
      ? endOfLocalDayUtc(occurredLocalDate, timeZone).toISOString()
      : new Date().toISOString();
    const body: Record<string, unknown> = {
      clientCaptureId,
      rawText,
      domain,
    };
    if (projectId !== "") body.projectId = projectId;
    if (isValidLocalDate(occurredLocalDate)) body.occurredAt = occurredAt;

    const result = await postJson("/api/captures", body);
    setBusy(false);
    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      if (result.status === 0) {
        await saveToOfflineQueue(clientCaptureId, occurredAt);
        return;
      }
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }

    resetForm("已保存");
    router.refresh();
  }

  /** 网络失败时暂存本机；复用同一个幂等键，避免「请求其实已落库、响应丢失」造成重复。 */
  async function saveToOfflineQueue(clientCaptureId: string, occurredAt: string): Promise<void> {
    try {
      await enqueueOfflineCapture({
        clientCaptureId,
        rawText,
        domain: domain as CaptureDomain,
        occurredAt,
        ...(projectId === "" ? {} : { projectId }),
      });
    } catch {
      // IndexedDB 不可用：保留表单内容，让用户恢复网络后重试，不假装已保存。
      setError("当前离线暂存不可用（浏览器未开放本机存储），网络恢复后请重新提交。");
      return;
    }
    resetForm("已暂存到本机，联网后会自动同步");
  }

  function resetForm(nextMessage: string): void {
    clientCaptureIdRef.current = "";
    setRawText("");
    setDomain("UNCLASSIFIED");
    setProjectId("");
    setOccurredLocalDate("");
    setMessage(nextMessage);
  }

  return (
    <form className="space-y-3" onSubmit={handleSubmit}>
      <Field label="原文" required hint="1–5000 字，逐字保存，不做任何改写" error={fieldErrors.rawText?.[0]}>
        {(control) => (
          <textarea
            {...control}
            autoFocus
            className={TEXTAREA_CLASS}
            value={rawText}
            maxLength={5000}
            onChange={(event) => setRawText(event.target.value)}
            placeholder="此刻想到了什么？先记下来。"
          />
        )}
      </Field>

      <Field label="领域" error={fieldErrors.domain?.[0]}>
        {(control) => (
          <Select {...control} value={domain} onChange={(event) => setDomain(event.target.value)}>
            {CAPTURE_DOMAINS.map((value) => (
              <option key={value} value={value}>
                {CAPTURE_DOMAIN_LABELS[value]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={busy} aria-busy={busy}>
          {busy ? "保存中…" : "保存"}
        </Button>
        <Link
          href="/inbox"
          className="text-accent inline-flex min-h-11 items-center text-sm underline underline-offset-4"
        >
          查看收件箱
        </Link>
        {message === "" ? null : (
          <p role="status" className="text-success text-sm font-medium">
            {message}
          </p>
        )}
        {error === "" ? null : (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </div>

      <details className="border-border rounded-md border">
        <summary className="text-ink-muted flex min-h-11 cursor-pointer items-center px-3 text-sm">
          可选：项目 / 发生日期
        </summary>
        <div className="grid gap-3 border-t border-border p-3 sm:grid-cols-2">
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
        </div>
      </details>
    </form>
  );
}
