import { z } from "zod";
import {
  localeSchema,
  themeSchema,
  timezoneSchema,
  weekStartsOnSchema,
} from "@/lib/schemas/common";

/**
 * `PATCH /api/settings` 请求体。
 *
 * 四个字段全部可选（PATCH 语义：只改传了的），但至少要传一个——
 * 空对象是调用方的 bug，静默返回 200 会掩盖它。
 *
 * `timezone` 的合法性由 `timezoneSchema` 里的 `Intl` 试探决定，
 * 因此 `"Mars/Base"` 会得到 400 `VALIDATION_FAILED`。
 */
export const updatePreferencesInputSchema = z
  .object({
    timezone: timezoneSchema.optional(),
    locale: localeSchema.optional(),
    weekStartsOn: weekStartsOnSchema.optional(),
    theme: themeSchema.optional(),
  })
  .refine(
    (value) => Object.values(value).some((item) => item !== undefined),
    "至少需要提供一项要修改的偏好",
  );

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesInputSchema>;
