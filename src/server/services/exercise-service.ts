import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors/app-error";
import type { Paginated } from "@/lib/pagination";
import { toExerciseDto, type ExerciseDto } from "@/modules/fitness/dto";
import { isUniqueConstraintError } from "@/modules/fitness/rules/workout";
import type { CreateExerciseInput, ListExercisesQuery } from "@/modules/fitness/schemas";
import { exerciseRepository } from "@/server/repositories/exercise-repository";
import { createServiceContext, type ServiceContext } from "./context";

/**
 * Exercise 动作库服务（phase2-design.md §3.1 / T25）。
 *
 * - `list`：按名称搜索 + 分页。
 * - `create`：名称唯一，同名 → 409 `CONFLICT`（`fieldErrors.name`）。
 *   训练录入时"只给名称"走的是 `workoutService.create` 内部 upsert，不经过这里，
 *   因此不会因重复名称报错。
 */
export type { CreateExerciseInput, ExerciseDto, ListExercisesQuery };

export const exerciseService = {
  async list(
    query: ListExercisesQuery,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<Paginated<ExerciseDto>> {
    const where: Prisma.ExerciseWhereInput =
      query.q === undefined ? {} : { name: { contains: query.q } };
    const page = await exerciseRepository.findPage(where, query, ctx);
    return {
      items: page.items.map((row) => toExerciseDto(row)),
      meta: page.meta,
    };
  },

  async create(
    input: CreateExerciseInput,
    ctx: ServiceContext = createServiceContext(),
  ): Promise<ExerciseDto> {
    const existing = await exerciseRepository.findByName(input.name, ctx.prisma);
    if (existing !== null) {
      throw AppError.conflict("动作库里已有同名动作", {
        fieldErrors: { name: ["动作名称已存在"] },
        formErrors: [],
      });
    }

    try {
      const created = await exerciseRepository.create(input, ctx.prisma);
      return toExerciseDto(created);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict("动作库里已有同名动作", {
          fieldErrors: { name: ["动作名称已存在"] },
          formErrors: [],
        });
      }
      throw error;
    }
  },
};
