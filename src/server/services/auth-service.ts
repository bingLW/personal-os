import "server-only";
import type { AuthenticatedOwner } from "@/lib/api/handler";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { auditService } from "@/server/audit/audit-service";
import { assertPasswordPolicy, hashPassword, verifyPassword } from "@/server/auth/password";
import {
  assertLoginAllowed,
  clearLoginFailures,
  recordLoginFailure,
} from "@/server/auth/rate-limit";
import {
  createSession,
  revokeAllSessions,
  revokeSession,
  validateSession,
} from "@/server/auth/session";
import { sha256Hex } from "@/server/auth/tokens";
import { ownerRepository } from "@/server/repositories/owner-repository";

export type AuthResult = {
  owner: AuthenticatedOwner;
  sessionToken: string;
  expiresAt: Date;
};

/**
 * 延迟构造的"哑哈希"，用于账号不存在时也执行一次 Argon2 校验，
 * 使响应时间不因账号是否存在而显著不同（降低用户枚举风险）。
 */
let dummyHashPromise: Promise<string> | undefined;
function getDummyPasswordHash(): Promise<string> {
  dummyHashPromise ??= hashPassword("personal-os-dummy-password-for-timing");
  return dummyHashPromise;
}

/** 校验 `SETUP_TOKEN`（若配置）。未配置时只依赖数据库状态。 */
function assertSetupToken(provided: string | undefined): void {
  const expected = serverEnv.SETUP_TOKEN;
  if (expected === undefined) {
    return;
  }
  if (provided === undefined || provided === "" || provided !== expected) {
    throw AppError.forbidden("SETUP_TOKEN 校验失败");
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === "P2002";
}

/**
 * 认证用例编排 —— **唯一入口**。
 *
 * 服务层只抛 `AppError`；不感知 `Request` / `Response`，也不感知 React。
 */
export const authService = {
  /** setup 是否仍可用：`owner_account` 行数为 0 时可用。 */
  async isSetupRequired(): Promise<boolean> {
    const count = await ownerRepository.count();
    return count === 0;
  },

  /**
   * 创建唯一所有者。已存在则抛 `AppError.setupClosed()`。
   * 并发首启时由数据库 `singletonKey` 唯一约束兜底（P2002 → SETUP_CLOSED）。
   */
  async createOwner(input: {
    email: string;
    password: string;
    timezone?: string;
    setupToken?: string;
  }): Promise<AuthResult> {
    assertSetupToken(input.setupToken);

    const existing = await ownerRepository.count();
    if (existing > 0) {
      throw AppError.setupClosed();
    }

    assertPasswordPolicy(input.password, input.email);
    const passwordHash = await hashPassword(input.password);

    let owner;
    try {
      owner = await ownerRepository.create({
        email: input.email,
        passwordHash,
        ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        // 并发首启：数据库唯一约束先赢，后来者拿到 409
        throw AppError.setupClosed();
      }
      throw error;
    }

    const session = await createSession(owner.id);

    await auditService.record({
      action: "OWNER_CREATED",
      entityType: "OwnerAccount",
      entityId: owner.id,
      actor: "OWNER",
    });

    logger.info("所有者账号已创建", { ownerId: owner.id });

    return {
      owner: {
        id: owner.id,
        email: owner.email,
        timezone: owner.timezone,
        weekStartsOn: owner.weekStartsOn,
        sessionId: session.sessionId,
      },
      sessionToken: session.token,
      expiresAt: session.expiresAt,
    };
  },

  /**
   * 登录。被限速抛 `rateLimited`；凭据错误抛 `unauthenticated`
   * （**不区分**"用户不存在"与"密码错误"，避免用户枚举）。
   */
  async login(input: {
    email: string;
    password: string;
    ip: string;
    userAgent?: string;
  }): Promise<AuthResult> {
    await assertLoginAllowed(input.email, input.ip);

    const owner = await ownerRepository.findByEmail(input.email);

    if (owner === null) {
      // 与"密码错误"保持相近耗时
      const dummyHash = await getDummyPasswordHash();
      await verifyPassword(dummyHash, input.password);
      await recordLoginFailure(input.email, input.ip);
      await auditService.record({
        action: "LOGIN_FAILED",
        entityType: "OwnerAccount",
        entityId: "unknown",
        actor: "SYSTEM",
        ipHash: sha256Hex(input.ip),
      });
      throw AppError.unauthenticated("邮箱或密码不正确");
    }

    const passwordOk = await verifyPassword(owner.passwordHash, input.password);
    if (!passwordOk) {
      await recordLoginFailure(input.email, input.ip);
      await auditService.record({
        action: "LOGIN_FAILED",
        entityType: "OwnerAccount",
        entityId: owner.id,
        actor: "SYSTEM",
        ipHash: sha256Hex(input.ip),
      });
      throw AppError.unauthenticated("邮箱或密码不正确");
    }

    await clearLoginFailures(input.email, input.ip);

    const session = await createSession(owner.id, {
      ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      ip: input.ip,
    });

    await ownerRepository.updateLastLogin(owner.id);

    await auditService.record({
      action: "LOGIN_SUCCEEDED",
      entityType: "OwnerAccount",
      entityId: owner.id,
      actor: "OWNER",
      ipHash: sha256Hex(input.ip),
    });

    return {
      owner: {
        id: owner.id,
        email: owner.email,
        timezone: owner.timezone,
        weekStartsOn: owner.weekStartsOn,
        sessionId: session.sessionId,
      },
      sessionToken: session.token,
      expiresAt: session.expiresAt,
    };
  },

  /** 退出登录：撤销当前会话。 */
  async logout(sessionId: string, ownerId?: string): Promise<void> {
    await revokeSession(sessionId);
    await auditService.record({
      action: "LOGOUT",
      entityType: "Session",
      entityId: sessionId,
      actor: "OWNER",
    });
    if (ownerId !== undefined) {
      logger.info("会话已撤销", { ownerId, sessionId });
    }
  },

  /**
   * 改密：校验旧密码 → 更新哈希 → 撤销**除当前会话外**的全部会话。
   * 旧密码不正确抛 400 `VALIDATION_FAILED`（字段级错误）。
   */
  async changePassword(input: {
    ownerId: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    const owner = await ownerRepository.findById(input.ownerId);
    if (owner === null) {
      throw AppError.unauthenticated();
    }

    const currentOk = await verifyPassword(owner.passwordHash, input.currentPassword);
    if (!currentOk) {
      throw AppError.validation("当前密码不正确", {
        fieldErrors: { currentPassword: ["当前密码不正确"] },
      });
    }

    assertPasswordPolicy(input.newPassword, owner.email);
    const passwordHash = await hashPassword(input.newPassword);
    await ownerRepository.updatePassword(owner.id, passwordHash);

    const revoked = await revokeAllSessions(owner.id, input.sessionId);

    await auditService.record({
      action: "PASSWORD_CHANGED",
      entityType: "OwnerAccount",
      entityId: owner.id,
      actor: "OWNER",
    });

    logger.info("密码已更新", { ownerId: owner.id, revokedSessions: revoked });
  },

  /** 供 `withOwner` 使用：token → 当前所有者 + 会话 ID。 */
  async validate(
    token: string,
  ): Promise<{ owner: AuthenticatedOwner; sessionId: string } | null> {
    const validated = await validateSession(token);
    if (validated === null) {
      return null;
    }
    return { owner: validated.owner, sessionId: validated.session.id };
  },
};

export type AuthService = typeof authService;
