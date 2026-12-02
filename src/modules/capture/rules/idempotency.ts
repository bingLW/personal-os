/**
 * QuickCapture 幂等判定（纯函数，无 IO）。
 *
 * 幂等键是客户端生成的 `clientCaptureId`（唯一索引兜底）。
 * 这里只做"是否同一幂等键冲突"的判定，绝不吞掉其它数据库错误。
 */

/** Prisma 唯一约束冲突码。用鸭子类型判断，避免 bundler 下 instanceof 失效。 */
export function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { code?: unknown }).code === "P2002";
}

/** 唯一键冲突后必须能查回原记录；查不回说明不是可安全复用的幂等命中。 */
export function canReuseExisting(existing: { id: string } | null): existing is { id: string } {
  return existing !== null;
}
