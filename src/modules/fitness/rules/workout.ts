import { AppError } from "@/lib/errors/app-error";
import type { WorkoutType } from "../schemas";

/**
 * 健身领域纯函数（phase2-design.md §3.1 / T25）。
 *
 * 这里只做无 IO 的判定与计算，方便单测覆盖；服务层复用同一份逻辑，
 * 避免"校验在 schema、计算在服务、测试又各写一遍"的三份口径。
 */

/** 动作组序号的合法区间，与 `exerciseSetInputSchema` 的上限保持一致。 */
export const SET_ORDER_MIN = 1;
export const SET_ORDER_MAX = 100;

export type SetOrderInput = { setOrder: number };
export type SetVolumeInput = { weight: number | null; reps: number | null };

/**
 * 校验一次请求内的动作组序号：必须是 1–100 的整数，且**不能重复**。
 *
 * 重复即抛 `VALIDATION_FAILED`，`details.fieldErrors.sets` 是可定位到问题组的
 * 文案（前端按 `sets` 字段展示）。纯函数，服务层在写库前调用，保证事务不被脏数据打开。
 */
export function assertSetOrders(sets: readonly SetOrderInput[]): void {
  const problems: string[] = [];
  const seen = new Set<number>();

  sets.forEach((set, index) => {
    const order = set.setOrder;
    if (!Number.isInteger(order) || order < SET_ORDER_MIN || order > SET_ORDER_MAX) {
      problems.push(
        `第 ${index + 1} 个动作组的序号必须是 ${SET_ORDER_MIN}–${SET_ORDER_MAX} 的整数`,
      );
      return;
    }
    if (seen.has(order)) {
      problems.push(`动作组序号重复：${order}`);
      return;
    }
    seen.add(order);
  });

  if (problems.length > 0) {
    throw AppError.validation("动作组序号不合法", {
      fieldErrors: { sets: problems },
      formErrors: [],
    });
  }
}

/**
 * 训练总容量：只有力量训练按 `Σ(weight × reps)` 计算，其它类型返回 0。
 * 缺少 `weight` 或 `reps` 的组跳过（有氧 / 骑行组通常没有这两项）。
 */
export function totalVolumeOf(
  workoutType: WorkoutType | string,
  sets: readonly SetVolumeInput[],
): number {
  if (workoutType !== "STRENGTH") {
    return 0;
  }

  let total = 0;
  for (const set of sets) {
    if (set.weight === null || set.reps === null) {
      continue;
    }
    if (!Number.isFinite(set.weight) || !Number.isFinite(set.reps)) {
      continue;
    }
    total += set.weight * set.reps;
  }
  return total;
}

/** Prisma 唯一约束冲突码。用鸭子类型判断，避免 bundler 下 `instanceof` 失效。 */
export function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { code?: unknown }).code === "P2002";
}
