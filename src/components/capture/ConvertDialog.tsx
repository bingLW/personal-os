"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { postJson, type FieldErrors } from "@/lib/api/client";
import {
  CONVERSION_TARGET_LABELS,
  CONVERSION_TARGETS,
  type CaptureStatus,
  type ConversionTarget,
} from "@/modules/capture/schemas";
import {
  RaidConversionForm,
  TaskConversionForm,
  WorkLogConversionForm,
  type ProjectOption,
} from "./conversion-forms";

/**
 * 收件箱里的「转换」入口（phase1-design.md §3.6 / T22）。
 *
 * 用原生 `<dialog>` + `showModal()`：焦点陷阱、Esc 关闭、语义 `role="dialog"`
 * 都不用自己实现。三条行为约定：
 * 1. **原文只读**：对话框里展示的 `rawText` 不可编辑，转换不改写原文；
 * 2. **关闭即零写入**：不点确认就关掉，一个请求都不会发；
 * 3. **409 是业务态不是输入错误**：看到 409 说明别处已转换过，提示「该记录已转换」
 *    并 `router.refresh()` 把列表刷成最新状态。
 *
 * `idempotencyKey` 在每次打开对话框时生成一次，重试沿用同一个键；
 * 真正防重复转换的是服务端 `status` 条件更新（客户端键只是配合离线重放）。
 */
export type ConvertibleCapture = {
  id: string;
  rawText: string;
  projectId: string | null;
  status: CaptureStatus;
};

export function ConvertDialog({
  capture,
  projects,
  timeZone,
}: {
  capture: ConvertibleCapture;
  projects: readonly ProjectOption[];
  timeZone: string;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const idempotencyKeyRef = useRef("");
  const titleId = useId();
  const [target, setTarget] = useState<ConversionTarget>("WORKLOG");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  function handleOpen(): void {
    idempotencyKeyRef.current = crypto.randomUUID();
    setError("");
    setFieldErrors({});
    setBusy(false);
    dialogRef.current?.showModal();
  }

  function handleClose(): void {
    dialogRef.current?.close();
  }

  function handleDialogClose(): void {
    // 关闭后清空临时状态：下次打开是干净的一次转换，重试键也会换新。
    setBusy(false);
    setError("");
    setFieldErrors({});
    idempotencyKeyRef.current = "";
  }

  async function handleSubmit(payload: Record<string, unknown>): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    setFieldErrors({});

    const idempotencyKey =
      idempotencyKeyRef.current === "" ? (idempotencyKeyRef.current = crypto.randomUUID()) : idempotencyKeyRef.current;

    const result = await postJson(`/api/captures/${capture.id}/convert`, {
      target,
      idempotencyKey,
      payload,
    });
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.push("/login");
        return;
      }
      if (result.status === 409) {
        setError("该记录已转换");
        router.refresh();
        return;
      }
      setFieldErrors(result.fieldErrors ?? {});
      setError(result.message);
      return;
    }

    // 成功：关掉对话框并刷新列表，状态徽章会变成「已确认」。
    dialogRef.current?.close();
    router.refresh();
  }

  const formProps = {
    rawText: capture.rawText,
    defaultProjectId: capture.projectId ?? "",
    projects,
    timeZone,
    fieldErrors,
    busy,
    onSubmit: (payload: Record<string, unknown>) => {
      void handleSubmit(payload);
    },
    onCancel: handleClose,
  };

  return (
    <>
      <Button variant="secondary" onClick={handleOpen}>
        转换
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="border-border bg-surface text-ink m-auto w-[min(92vw,34rem)] max-h-[85vh] overflow-y-auto rounded-lg border p-0 backdrop:bg-black/40"
        onClick={(event) => {
          // 点遮罩（dialog 自身而非内容）关闭，不触发任何写入。
          if (event.target === dialogRef.current) {
            handleClose();
          }
        }}
        onCancel={(event) => {
          // 提交中不允许 Esc 关掉，避免"以为取消了其实已转换"。
          if (busy) {
            event.preventDefault();
          }
        }}
        onClose={handleDialogClose}
      >
        <div className="space-y-4 p-4 md:p-6">
          <header className="space-y-1">
            <h2 id={titleId} className="text-ink text-base font-semibold">
              转换快速记录
            </h2>
            <p className="text-ink-muted text-sm leading-relaxed">
              转换会新建一条记录，并把来源指回这条原文；原文本身不会被修改。
            </p>
          </header>

          <div className="space-y-1.5">
            <p className="text-ink text-sm font-medium">原文（只读）</p>
            <p className="border-border bg-surface-muted text-ink max-h-40 overflow-y-auto rounded-md border p-3 text-sm break-words whitespace-pre-wrap">
              {capture.rawText}
            </p>
          </div>

          <Field label="转换目标" error={fieldErrors.target?.[0]}>
            {(control) => (
              <Select
                {...control}
                value={target}
                onChange={(event) => {
                  setTarget(event.target.value as ConversionTarget);
                  setError("");
                  setFieldErrors({});
                }}
              >
                {CONVERSION_TARGETS.map((value) => (
                  <option key={value} value={value}>
                    {CONVERSION_TARGET_LABELS[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          {error === "" ? null : (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}

          {target === "WORKLOG" ? (
            <WorkLogConversionForm key="WORKLOG" {...formProps} />
          ) : target === "TASK" ? (
            <TaskConversionForm key="TASK" {...formProps} />
          ) : (
            <RaidConversionForm key="RAID" {...formProps} />
          )}
        </div>
      </dialog>
    </>
  );
}
