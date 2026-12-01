import { hash, verify } from "@node-rs/argon2";
import type { Algorithm, Options } from "@node-rs/argon2";
import { AppError } from "@/lib/errors/app-error";

/**
 * `@node-rs/argon2` 的 `Algorithm` 是 **ambient const enum**，在
 * `verbatimModuleSyntax` 下无法直接引用成员（TS2748），因此用其数值字面量 2。
 * 语义等价于 `Algorithm.Argon2id`，由下方单测（PHC 串含 `$argon2id$`）兜底验证。
 */
const ARGON2ID = 2 as Algorithm;

/**
 * Argon2id 参数（OWASP 推荐的最低档，移动/小 VPS 可接受）。
 * 参数**不得**改动，改动即破坏既有哈希的兼容性（PHC 串自带参数，校验仍可用，
 * 但新哈希的成本会与设计文档不一致）。
 */
export const ARGON2_OPTIONS: Options = {
  algorithm: ARGON2ID,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * 生成 PHC 格式哈希串（形如 `$argon2id$v=19$m=19456,t=2,p=1$...`）。
 * 每次调用使用随机 salt，因此同一密码两次哈希结果不同。
 */
export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

/**
 * 校验密码。
 * 哈希串格式非法 / 算法不支持时返回 `false`，**不抛错**（避免把解析细节暴露出去）。
 */
export async function verifyPassword(passwordHash: string, plain: string): Promise<boolean> {
  if (passwordHash === "" || plain === "") {
    return false;
  }
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

/**
 * 密码策略：12–128 字符、非全空白、不得等于邮箱（忽略大小写）。
 * 失败抛 `AppError.validation`，`details.fieldErrors.password` 里带具体原因。
 */
export function assertPasswordPolicy(plain: string, email: string): void {
  const errors: string[] = [];

  if (plain.length < PASSWORD_MIN_LENGTH) {
    errors.push(`密码至少 ${PASSWORD_MIN_LENGTH} 个字符`);
  }
  if (plain.length > PASSWORD_MAX_LENGTH) {
    errors.push(`密码最多 ${PASSWORD_MAX_LENGTH} 个字符`);
  }
  if (plain.trim() === "") {
    errors.push("密码不能全部为空白字符");
  }
  if (email.trim() !== "" && plain.toLowerCase() === email.trim().toLowerCase()) {
    errors.push("密码不能与邮箱相同");
  }

  if (errors.length > 0) {
    throw AppError.validation("密码不符合要求", { fieldErrors: { password: errors } });
  }
}
