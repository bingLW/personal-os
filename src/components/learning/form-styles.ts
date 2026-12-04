/**
 * 学习页表单里长文本域的统一样式。
 *
 * 与 `Input` / `Select` 一致的视觉与触控规格（`text-base` 防止 iOS 自动放大，
 * `aria-invalid:` 由 `Field` 注入时给出危险色边框）；单独抽出来是为了让
 * 两个表单共用同一份样式，而不是各写一遍容易漂移的 class 串。
 */
export const TEXTAREA_CLASS =
  "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-28 w-full resize-y rounded-md border px-3 py-2 text-base focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger";
