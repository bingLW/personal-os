import "server-only";
import type { AuthenticatedOwner } from "@/lib/api/handler";
import { sessionRepository } from "@/server/repositories/session-repository";
import { generateSessionToken, hashSessionToken, sha256Hex } from "./tokens";

/** 滑动过期：默认 7 天。 */
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
/** 绝对过期：默认 30 天，永不延长。 */
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
/** 已过半 TTL 才写库续期，避免每请求一次 UPDATE。 */
export const SESSION_RENEW_THRESHOLD_MS = SESSION_IDLE_MS / 2;

export type SessionRecord = {
  id: string;
  ownerId: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
};

export type IssuedSession = {
  token: string;
  expiresAt: Date;
  sessionId: string;
};

export type ValidatedSession = {
  session: SessionRecord;
  owner: AuthenticatedOwner;
};

/**
 * 创建会话：生成 token → 只存 HMAC 摘要 → 返回明文 token（仅用于 Set-Cookie）。
 */
export async function createSession(
  ownerId: string,
  meta: { userAgent?: string; ip?: string } = {},
): Promise<IssuedSession> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();

  const expiresAt = new Date(now + SESSION_IDLE_MS);
  const absoluteExpiresAt = new Date(now + SESSION_ABSOLUTE_MS);

  await sessionRepository.create({
    tokenHash,
    ownerId,
    expiresAt,
    absoluteExpiresAt,
    ...(meta.userAgent === undefined ? {} : { userAgent: meta.userAgent }),
    ...(meta.ip === undefined ? {} : { ipHash: sha256Hex(meta.ip) }),
  });

  const created = await sessionRepository.findByTokenHash(tokenHash);
  if (created === null) {
    throw new Error("会话创建后无法回读，数据库状态异常");
  }

  return { token, expiresAt, sessionId: created.id };
}

/**
 * 校验会话；返回 `null` 表示无效（不存在 / 已撤销 / 已过期）。
 *
 * 有效且已过半 TTL 时顺手滑动续期（不越过绝对过期时间）。
 */
export async function validateSession(token: string): Promise<ValidatedSession | null> {
  if (token === "") {
    return null;
  }

  const tokenHash = hashSessionToken(token);
  const record = await sessionRepository.findByTokenHash(tokenHash);
  if (record === null) {
    return null;
  }

  const now = Date.now();
  if (record.revokedAt !== null) {
    return null;
  }
  if (record.expiresAt.getTime() <= now) {
    return null;
  }
  if (record.absoluteExpiresAt.getTime() <= now) {
    return null;
  }

  let expiresAt = record.expiresAt;
  const remaining = expiresAt.getTime() - now;
  if (remaining < SESSION_RENEW_THRESHOLD_MS) {
    expiresAt = new Date(Math.min(now + SESSION_IDLE_MS, record.absoluteExpiresAt.getTime()));
    await sessionRepository.touch(record.id, expiresAt);
  }

  return {
    session: {
      id: record.id,
      ownerId: record.ownerId,
      expiresAt,
      absoluteExpiresAt: record.absoluteExpiresAt,
    },
    owner: {
      id: record.owner.id,
      email: record.owner.email,
      timezone: record.owner.timezone,
      weekStartsOn: record.owner.weekStartsOn,
      sessionId: record.id,
    },
  };
}

/** 撤销单个会话（logout）。 */
export async function revokeSession(sessionId: string): Promise<void> {
  await sessionRepository.revoke(sessionId);
}

/** 撤销某 owner 的全部会话，可保留一个（改密时保留当前会话）。返回被撤销数量。 */
export async function revokeAllSessions(
  ownerId: string,
  exceptSessionId?: string,
): Promise<number> {
  return sessionRepository.revokeAllForOwner(ownerId, exceptSessionId);
}

/** 清理已过期会话（Phase 0 供 health / 运维脚本调用）。返回删除行数。 */
export async function purgeExpiredSessions(): Promise<number> {
  return sessionRepository.deleteExpired(new Date());
}
