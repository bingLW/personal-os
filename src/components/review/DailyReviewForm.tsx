"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AiDraftPanel } from "@/components/review/AiDraftPanel";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { TEXTAREA_CLASS } from "@/components/ui/textarea-styles";
import { putJson, type FieldErrors } from "@/lib/api/client";
import type { DailyReviewDto } from "@/modules/review/dto";
import { DAILY_REVIEW_TEXT_MAX } from "@/modules/review/schemas";

/**
 * 日复盘「我的记录」表单（T32）。
 *
 * ## 三态语义怎么保证（T31 最容易用错的地方）
 *
 * 服务端 `PUT /api/reviews/daily` 的约定是：**字段不出现 = 不改这一栏**、
 * `""` = 主动清空、其它 = 覆盖。所以前端绝不能"把四个框一起提交"——
 * 用户只改「今日亮点」时，另外三个框若被当作 `""` 提交就会被清空。
 *
 * 这里的做法是**基线对比**：
 * 1. 挂载时把服务端给的 `review` 存成 `baseline`，同时作为 `draft`；
 * 2. 提交时逐字段比较 `draft[k] !== baseline[k]`，**只把变了的字段放进 body**；
 * 3. 成功后 `setBaseline(draft)` 把基线前移，按钮立刻回到"未修改"状态。
 *
 * 三个边界都因此正确：
 * - 清空一个有内容的框 → `""` ≠ 原值 → 提交 `""` → 服务端落 `null`；
 * - 改了又改回去 → 等于基线 → 不提交 → 服务端保留原值（正是用户看到的）；
 * - 一个框都没动 → `dirty === false` → 按钮禁用，不会写出一行全空的复盘。
 *
 * 组件用 `key={localDate}` 挂在页面上：换日期时整块重挂，`draft` / `baseline`
 * 都会按新日期的 `review` 重建；而保存后**不**重挂，所以「已保存」提示不会被刷掉。
 */
type TextFieldKey = "highlights" | "unfinished" | "reasons" | "personalNote";

type TextFieldSpec = {
  key: TextFieldKey;
  label: string;
  hint: string;
  placeholder: string;
};

const TEXT_FIELDS: readonly TextFieldSpec[] = [
  {
    key: "highlights",
    label: "今日亮点",
    hint: "做成了什么？哪件事值得记一笔？",
    placeholder: "例如：把复盘的统计口径定死了",
  },
  {
    key: "unfinished",
    label: "未完成的事",
    hint: "计划了但没做完的",
    placeholder: "例如：周报还没写完",
  },
  {
    key: "reasons",
    label: "原因",
    hint: "只写原因，不急着写对策",
    placeholder: "例如：上午被临时会议占满",
  },
  {
    key: "personalNote",
    label: "个人随记",
    hint: "不给别人看的那些话",
    placeholder: "想到什么写什么",
  },
];

type Draft = Record<TextFieldKey, string>;

function toDraft(review: DailyReviewDto | null): Draft {
  return {
    highlights: review?.highlights ?? "",
    unfinished: review?.unfinished ?? "",
    reasons: review?.reasons ?? "",
    personalNote: review?.personalNote ?? "",
  };
}

export function DailyReviewForm({
  localDate,
  review,
  aiEnabled,
}: {
  localDate: string;
  review: DailyReviewDto | null;
  aiEnabled: boolean;
}) {
  const router = useRouter();
  const [baseline, setBaseline] = useState<Draft>(() => toDraft(review));
  const [draft, setDraft] = useState<Draft>(() => toDraft(review));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // 只收集"用户真的改过"的字段
  const changed: Partial<Draft> = {};
  for (const field of TEXT_FIELDS) {
    if (draft[field.key] !== baseline[field.key]) {
      changed[field.key] = draft[field.key];
    }
  }
  const dirty = Object.keys(changed).length > 0;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !dirty) {
      return;
    }
    setMessage("");
    setFormError("");
    setFieldErrors({});

    setBusy(true);
    const result = await putJson<DailyReviewDto>("/api/reviews/daily", {
      localDate,
      ...changed,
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

    // 基线前移：保存成功后按钮立刻回到"未修改"，不会让人误以为还有未保存的改动
    setBaseline({ ...draft });
    setMessage("已保存");
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        {TEXT_FIELDS.map((field) => (
          <Field
            key={field.key}
            label={field.label}
            hint={field.hint}
            error={fieldErrors[field.key]?.[0]}
          >
            {(control) => (
              <textarea
                {...control}
                className={TEXTAREA_CLASS}
                value={draft[field.key]}
                maxLength={DAILY_REVIEW_TEXT_MAX}
                placeholder={field.placeholder}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraft((previous) => ({ ...previous, [field.key]: next }));
                }}
              />
            )}
          </Field>
        ))}
      </div>

      {aiEnabled ? (
        <AiDraftPanel
          target={{ purpose: "daily-review-draft", localDate }}
          initialDraft={review?.aiDraft ?? null}
          useLabel="今日亮点"
          onUse={(text) => {
            if (
              draft.highlights.trim() !== "" &&
              draft.highlights !== text &&
              !window.confirm("「今日亮点」已有内容，用 AI 草稿替换？")
            ) {
              return;
            }
            setDraft((previous) => ({ ...previous, highlights: text }));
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
        {dirty ? null : (
          <p className="text-ink-subtle text-xs">改动任意一个框后「保存」才可点。</p>
        )}
      </div>

      <p className="text-ink-subtle text-xs leading-relaxed">
        保存时只提交你改过的框：没动的框不会被清空，清空的框会真的清空。
      </p>
    </form>
  );
}
