import { z } from "zod";
import { emailSchema, isValidTimeZone, passwordSchema } from "@/lib/schemas/common";

export { emailSchema, passwordSchema };

export const timezoneSchema = z.string().refine(isValidTimeZone, "无效的 IANA 时区");

/** `POST /api/auth/setup` 请求体。 */
export const setupInputSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  timezone: timezoneSchema.optional(),
  setupToken: z.string().optional(),
});

/** `POST /api/auth/login` 请求体。 */
export const loginInputSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

/** `POST /api/auth/change-password` 请求体。 */
export const changePasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type SetupInput = z.infer<typeof setupInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;
