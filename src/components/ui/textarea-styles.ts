/**
 * 长文本域的统一视觉与触控规格。
 *
 * 抽到 `components/ui` 是因为它被学习页与复盘页共用：`Input` / `Select` 有组件，
 * 但 `<textarea>` 的样式没有组件封装（需要 `rows` / `min-h` 差异），所以共享的是
 * 一份 class 串而不是一个组件——比让两个领域各写一遍容易漂移的串要好。
 *
 * 关键点：
 * - `text-base`（16px）防止 iOS Safari 聚焦时自动放大页面；
 * - `min-h-28` 给多行输入留出触控与阅读空间；
 * - `aria-invalid:` 变体由 `Field` 注入时给出危险色边框。
 */
export const TEXTAREA_CLASS =
  "border-border bg-surface text-ink placeholder:text-ink-subtle block min-h-28 w-full resize-y rounded-md border px-3 py-2 text-base focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-danger";
