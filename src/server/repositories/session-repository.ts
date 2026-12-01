import "server-only";
import type { OwnerAccount, Session } from "@/generated/prisma/client";
import { prisma } from "@/server/db/client";

export type CreateSessionData = {
  tokenHash: string;
  ownerId: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent?: string;
  ipHash?: string;
};

/** 会话 + 所属 owner（校验时一次性取出，避免二次查询）。 */
export type SessionWithOwner = Session & { owner: OwnerAccount };

/**
 * `session` 表访问层。只做查询封装，不含业务规则。
 */
export const sessionRepository = {
  create(data: CreateSessionData): Promise<Session> {
    return prisma.session.create({
      data: {
        tokenHash: data.tokenHash,
        ownerId: data.ownerId,
        expiresAt: data.expiresAt,
        absoluteExpiresAt: data.absoluteExpiresAt,
        ...(data.userAgent === undefined ? {} : { userAgent: data.userAgent }),
        ...(data.ipHash === undefined ? {} : { ipHash: data.ipHash }),
      },
    });
  },

  findByTokenHash(tokenHash: string): Promise<SessionWithOwner | null> {
    return prisma.session.findUnique({
      where: { tokenHash },
      include: { owner: true },
    });
  },

  /** 滑动过期：更新 lastUsedAt 与 expiresAt。 */
  async touch(id: string, expiresAt: Date): Promise<void> {
    await prisma.session.update({
      where: { id },
      data: { lastUsedAt: new Date(), expiresAt },
    });
  },

  async revoke(id: string): Promise<void> {
    await prisma.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  /** 撤销某 owner 的全部有效会话，可保留一个（改密时保留当前会话）。 */
  async revokeAllForOwner(ownerId: string, exceptSessionId?: string): Promise<number> {
    const result = await prisma.session.updateMany({
      where: {
        ownerId,
        revokedAt: null,
        ...(exceptSessionId === undefined ? {} : { id: { not: exceptSessionId } }),
      },
      data: { revokedAt: new Date() },
    });
    return result.count;
  },

  /** 物理删除已过期或早已撤销的会话行（运维清理）。 */
  async deleteExpired(now: Date): Promise<number> {
    const result = await prisma.session.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { absoluteExpiresAt: { lt: now } }],
      },
    });
    return result.count;
  },
};

export type SessionRepository = typeof sessionRepository;
