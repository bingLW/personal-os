import "server-only";
import type { OwnerAccount, Session } from "@/generated/prisma/client";
import { prisma } from "@/server/db/client";

export type CreateOwnerData = {
  email: string;
  passwordHash: string;
  timezone?: string;
  displayName?: string;
};

export type OwnerPreferences = {
  timezone?: string;
  locale?: string;
  weekStartsOn?: number;
  dateFormat?: string;
  theme?: string;
  displayName?: string;
};

/**
 * `owner_account` 表访问层。
 * 只做查询封装，不含业务规则（业务规则在 `authService`）。
 */
export const ownerRepository = {
  /** 所有者行数。单行约束下只可能是 0 或 1，但用 count 便于表达"存在即可"。 */
  count(): Promise<number> {
    return prisma.ownerAccount.count();
  },

  findByEmail(email: string): Promise<OwnerAccount | null> {
    return prisma.ownerAccount.findUnique({ where: { email } });
  },

  findById(id: string): Promise<OwnerAccount | null> {
    return prisma.ownerAccount.findUnique({ where: { id } });
  },

  create(data: CreateOwnerData): Promise<OwnerAccount> {
    return prisma.ownerAccount.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        // singletonKey 使用 schema 默认值 1；显式写出以表达意图
        singletonKey: 1,
        ...(data.timezone === undefined ? {} : { timezone: data.timezone }),
        ...(data.displayName === undefined ? {} : { displayName: data.displayName }),
      },
    });
  },

  async updateLastLogin(id: string): Promise<void> {
    await prisma.ownerAccount.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  },

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await prisma.ownerAccount.update({
      where: { id },
      data: { passwordHash, passwordChangedAt: new Date() },
    });
  },

  updatePreferences(id: string, preferences: OwnerPreferences): Promise<OwnerAccount> {
    return prisma.ownerAccount.update({
      where: { id },
      data: {
        ...(preferences.timezone === undefined ? {} : { timezone: preferences.timezone }),
        ...(preferences.locale === undefined ? {} : { locale: preferences.locale }),
        ...(preferences.weekStartsOn === undefined
          ? {}
          : { weekStartsOn: preferences.weekStartsOn }),
        ...(preferences.dateFormat === undefined ? {} : { dateFormat: preferences.dateFormat }),
        ...(preferences.theme === undefined ? {} : { theme: preferences.theme }),
        ...(preferences.displayName === undefined ? {} : { displayName: preferences.displayName }),
      },
    });
  },
};

export type OwnerRepository = typeof ownerRepository;
export type OwnerRecord = OwnerAccount;
export type SessionRecordModel = Session;
