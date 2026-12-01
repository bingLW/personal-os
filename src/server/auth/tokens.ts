import { createHash, createHmac, randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env";

/** 32 字节 CSPRNG → base64url，共 43 字符（256 bit 熵）。 */
const SESSION_TOKEN_BYTES = 32;

/**
 * 生成会话 token。**只在 `Set-Cookie` 中出现一次**，不写日志、不落库明文。
 */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

/**
 * `HMAC-SHA256(AUTH_SECRET, token)` → hex，存 `session.tokenHash`。
 *
 * 用 HMAC 而非裸 SHA256，使 `AUTH_SECRET` 成为真正的密钥：
 * 轮换 AUTH_SECRET = 所有会话立即失效（这是特性）。
 */
export function hashSessionToken(token: string): string {
  return createHmac("sha256", serverEnv.AUTH_SECRET).update(token, "utf8").digest("hex");
}

/** 不可逆摘要，用于日志与限速 key（不得用于密码或会话 token 的存储）。 */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * 从请求头取客户端 IP：`x-forwarded-for` 首段，取不到返回 `"local"`。
 * 返回值只用于限速与摘要，**永不**明文落库。
 */
export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded !== null) {
    const first = forwarded.split(",")[0]?.trim();
    if (first !== undefined && first !== "") {
      return first;
    }
  }
  return "local";
}
