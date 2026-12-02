import type { OwnerAccount } from "@/generated/prisma/client";

/**
 * 偏好 DTO。
 *
 * 边界规则（phase0-design.md §4.4）：Route Handler 绝不直接返回 Prisma 模型，
 * `OwnerAccount` 含 `passwordHash`，必须显式白名单输出。
 */
export type PreferencesDto = {
  timezone: string;
  locale: string;
  weekStartsOn: number;
  theme: string;
  dateFormat: string;
};

/** 账户只读信息（设置页展示用）。 */
export type AccountDto = {
  email: string;
  displayName: string | null;
  /** ISO 8601 字符串，格式化交给调用方按 owner 时区处理。 */
  createdAtIso: string;
};

export function toPreferencesDto(owner: OwnerAccount): PreferencesDto {
  return {
    timezone: owner.timezone,
    locale: owner.locale,
    weekStartsOn: owner.weekStartsOn,
    theme: owner.theme,
    dateFormat: owner.dateFormat,
  };
}

export function toAccountDto(owner: OwnerAccount): AccountDto {
  return {
    email: owner.email,
    displayName: owner.displayName,
    createdAtIso: owner.createdAt.toISOString(),
  };
}
