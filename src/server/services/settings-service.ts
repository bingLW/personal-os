import "server-only";
import { AppError } from "@/lib/errors/app-error";
import type { AccountDto, PreferencesDto } from "@/modules/settings/dto";
import { toAccountDto, toPreferencesDto } from "@/modules/settings/dto";
import type { UpdatePreferencesInput } from "@/modules/settings/schemas";
import { ownerRepository } from "@/server/repositories/owner-repository";

export type AccountWithPreferences = {
  account: AccountDto;
  preferences: PreferencesDto;
};

/**
 * Prisma 的"记录不存在"错误码。
 *
 * 用鸭子类型判断而不是 `instanceof PrismaClientKnownRequestError`：
 * 生成客户端的类实例在 edge/bundler 场景下可能被复制，`instanceof` 不可靠。
 */
function isRecordNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { code?: unknown }).code === "P2025";
}

/**
 * 偏好设置用例。
 *
 * Phase 0 只读写 `OwnerAccount` 上已有的五列（timezone / locale / weekStartsOn /
 * dateFormat / theme），**不新建表、不加迁移**。
 */
export const settingsService = {
  /** 账户信息 + 偏好，一次查询拿全（设置页用）。 */
  async getAccount(ownerId: string): Promise<AccountWithPreferences> {
    const owner = await ownerRepository.findById(ownerId);
    if (owner === null) {
      throw AppError.notFound("账户不存在");
    }
    return { account: toAccountDto(owner), preferences: toPreferencesDto(owner) };
  },

  async getPreferences(ownerId: string): Promise<PreferencesDto> {
    const owner = await ownerRepository.findById(ownerId);
    if (owner === null) {
      throw AppError.notFound("账户不存在");
    }
    return toPreferencesDto(owner);
  },

  /** 局部更新：只写传入的字段，返回更新后的完整偏好。 */
  async updatePreferences(
    ownerId: string,
    input: UpdatePreferencesInput,
  ): Promise<PreferencesDto> {
    try {
      const updated = await ownerRepository.updatePreferences(ownerId, {
        ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
        ...(input.locale === undefined ? {} : { locale: input.locale }),
        ...(input.weekStartsOn === undefined ? {} : { weekStartsOn: input.weekStartsOn }),
        ...(input.theme === undefined ? {} : { theme: input.theme }),
      });
      return toPreferencesDto(updated);
    } catch (error) {
      if (isRecordNotFoundError(error)) {
        throw AppError.notFound("账户不存在");
      }
      throw error;
    }
  },
};

export type SettingsService = typeof settingsService;
