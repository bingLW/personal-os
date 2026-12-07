"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AiDraftPanel } from "@/components/review/AiDraftPanel";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { TEXTAREA_CLASS } from "@/components/ui/textarea-styles";
import { putJson, type FieldErrors } from "@/lib/api/client";
import type { WeeklyReviewDto } from "@/modules/review/dto";
import { WEEKLY_REVIEW_TEXT_MAX } from "@/modules/review/schemas";

/**
 * 周复盘「下周重点」表单（T32）。
 *
 * 与日复盘同一套基线对比逻辑（见 `DailyReviewForm` 的注释）：只有正文被改过才提交，
 * 一个字的没动时按钮禁用，避免写出一行空复盘。
 *
 * **不传 `factsJson`**：服务端会用数据库重算后覆盖写入（phase2-design.md §8 D4），
 * 客户端算的数字传了也是白传；更不该拿"服务端返回的和我算的不一样"去报错。
 *
 * `weekStartLocalDate` 一定是页面用 `shiftWeekStart()` 算好的周首日，
 * 所以不会撞上服务端「非周首日 → 400」那道校验；真撞上时按 `formError` 展示原文。
 */
export function WeeklyReviewForm({
  weekStartLocalDate,
  review,
  aiEnabled,
}: {
  weekStartLocalDate: string;
  review: WeeklyReviewDto | null;
  aiEnabled: boolean;
}) {
  const router = useRouter();
  const initialText = review?.finalText ?? "";
  const [baseline, setBaseline] = useState(initialText);
  const [draft, setDraft] = useState(initialText);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const dirty = draft !== baseline;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !dirty) {
      return;
    }
    setMessage("");
    setFormError("");
    setFieldErrors({});

    setBusy(true);
    const result = await putJson<WeeklyReviewDto>("/api/reviews/weekly", {
      weekStartLocalDate,
      finalText: draft,
    });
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

    setBaseline(draft);
    setMessage("已保存");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <Field
        label="下周重点"
        hint="下一周最想推进的一两件事；写结论，不写流水账"
        error={fieldErrors.finalText?.[0]}
      >
        {(control) => (
          <textarea
            {...control}
            className={TEXTAREA_CLASS}
            value={draft}
            maxLength={WEEKLY_REVIEW_TEXT_MAX}
            placeholder="例如：把复盘页的事实统计接上真实数据，并把周键口径写进交接文档"
            onChange={(event) => setDraft(event.target.value)}
          />
        )}
      </Field>

      {aiEnabled ? (
        <AiDraftPanel
          target={{ purpose: "weekly-review-draft", weekStartLocalDate }}
          initialDraft={review?.aiDraft ?? null}
          useLabel="下周重点"
          onUse={(text) => {
            if (draft.trim() !== "" && draft !== text && !window.confirm("正文已有内容，用 AI 草稿替换？")) {
              return;
            }
            setDraft(text);
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !dirty} aria-busy={busy}>
          {busy ? "保存中…" : "保存"}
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
        {dirty ? null : <p className="text-ink-subtle text-xs">改动正文后「保存」才可点。</p>}
      </div>

      <p className="text-ink-subtle text-xs leading-relaxed">
        事实统计由服务端按数据库重算后保存，页面上的数字不会因为你改了正文而变。
      </p>
    </form>
  );
}
