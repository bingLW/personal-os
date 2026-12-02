import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import {
  createProjectSchema,
  listProjectsQuerySchema,
} from "@/modules/work/schemas/project";
import { createOwnerContext } from "@/server/services/context";
import { projectService } from "@/server/services/project-service";

/**
 * GET /api/projects — 项目列表。
 *
 * query 用 `.strict()` schema 解析：未知参数（例如把 `pageSize` 拼成 `pagesize`）
 * 直接 400，不能静默返回全量。
 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listProjectsQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const result = await projectService.list(query, createOwnerContext(owner.timezone));
  return ok(result.items, { meta: result.meta });
});

/** POST /api/projects — 项目创建；重名 code 由服务层抛 409 CONFLICT。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createProjectSchema.parse(await readJsonBody(req));
  const created = await projectService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
