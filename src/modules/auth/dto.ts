import type { AuthenticatedOwner } from "@/lib/api/handler";

/**
 * 对外的所有者 DTO。
 *
 * 边界规则（phase0-design.md §4.4）：Route Handler 绝不直接返回 Prisma 模型对象，
 * 含 `passwordHash` / `tokenHash` 的模型必须显式白名单输出。
 */
export type OwnerDto = {
  id: string;
  email: string;
  timezone: string;
  weekStartsOn: number;
};

export function toOwnerDto(owner: AuthenticatedOwner): OwnerDto {
  return {
    id: owner.id,
    email: owner.email,
    timezone: owner.timezone,
    weekStartsOn: owner.weekStartsOn,
  };
}
