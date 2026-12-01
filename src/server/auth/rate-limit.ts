import "server-only";
import { AppError } from "@/lib/errors/app-error";
import { prisma } from "@/server/db/client";
import { sha256Hex } from "./tokens";

/** 统计窗口：10 分钟。 */
export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
/** 窗口内允许的最大失败次数。 */
export const LOGIN_MAX_FAILURES = 5;
/** 触发阈值后的锁定时长：15 分钟。 */
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

/**
 * 限速 key：`login:<sha256(email.toLowerCase())>:<sha256(ip)>`。
 * 邮箱与 IP 都只以摘要形式出现，表里不留可识别信息。
 */
export function buildLoginThrottleKey(email: string, ip: string): string {
  return `login:${sha256Hex(email.trim().toLowerCase())}:${sha256Hex(ip)}`;
}

/** 当前是否被锁定；被锁定则抛 `AppError.rateLimited`（带 Retry-After 秒数）。 */
export async function assertLoginAllowed(email: string, ip: string): Promise<void> {
  const key = buildLoginThrottleKey(email, ip);
  const record = await prisma.authThrottle.findUnique({ where: { key } });
  if (record === null) {
    return;
  }

  const now = Date.now();
  if (record.lockedUntil !== null && record.lockedUntil.getTime() > now) {
    throw AppError.rateLimited((record.lockedUntil.getTime() - now) / 1000);
  }
}

/**
 * 记录一次登录失败。
 *
 * - 窗口内（10 分钟）累计；窗口过期或锁定已解除则重新计数
 * - 达到 5 次 → 锁定 15 分钟
 */
export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  const key = buildLoginThrottleKey(email, ip);
  const now = new Date();
  const windowStartMs = now.getTime() - LOGIN_WINDOW_MS;

  const existing = await prisma.authThrottle.findUnique({ where: { key } });

  if (existing === null) {
    const lockedUntil =
      LOGIN_MAX_FAILURES <= 1 ? new Date(now.getTime() + LOGIN_LOCK_MS) : null;
    await prisma.authThrottle.create({
      data: {
        key,
        failureCount: 1,
        firstFailureAt: now,
        lastFailureAt: now,
        ...(lockedUntil === null ? {} : { lockedUntil }),
      },
    });
    return;
  }

  const windowExpired =
    existing.firstFailureAt === null || existing.firstFailureAt.getTime() <= windowStartMs;
  const lockExpired =
    existing.lockedUntil !== null && existing.lockedUntil.getTime() <= now.getTime();
  const shouldReset = windowExpired || lockExpired;

  const failureCount = shouldReset ? 1 : existing.failureCount + 1;
  const firstFailureAt = shouldReset ? now : existing.firstFailureAt;
  const lockedUntil =
    failureCount >= LOGIN_MAX_FAILURES ? new Date(now.getTime() + LOGIN_LOCK_MS) : null;

  await prisma.authThrottle.update({
    where: { key },
    data: {
      failureCount,
      firstFailureAt,
      lastFailureAt: now,
      lockedUntil,
    },
  });
}

/** 登录成功后清空计数。 */
export async function clearLoginFailures(email: string, ip: string): Promise<void> {
  const key = buildLoginThrottleKey(email, ip);
  await prisma.authThrottle.deleteMany({ where: { key } });
}

/** 读取当前剩余锁定秒数（0 表示未锁定），供测试与诊断使用。 */
export async function getLoginLockRemainingSeconds(email: string, ip: string): Promise<number> {
  const key = buildLoginThrottleKey(email, ip);
  const record = await prisma.authThrottle.findUnique({ where: { key } });
  if (record === null || record.lockedUntil === null) {
    return 0;
  }
  const remainingMs = record.lockedUntil.getTime() - Date.now();
  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000);
}
