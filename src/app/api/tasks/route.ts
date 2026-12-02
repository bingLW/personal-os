import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { ok } from "@/lib/api/response";
import { searchParamsToObject } from "@/modules/work/schemas/common";
import { createTaskSchema, listTasksQuerySchema } from "@/modules/work/schemas/task";
import { settingsService } from "@/server/services/settings-service";
import { createOwnerContext } from "@/server/services/context";
import { taskService } from "@/server/services/task-service";

/** GET /api/tasks — 列表：筛选 + view=today/week/all + 分页。 */
export const GET = withOwner(async ({ req, owner }) => {
  const query = listTasksQuerySchema.parse(searchParamsToObject(req.nextUrl.searchParams));
  const preferences = await settingsService.getPreferences(owner.id);
  const result = await taskService.list(
    { ...query, timeZone: owner.timezone, weekStartsOn: preferences.weekStartsOn },
    createOwnerContext(owner.timezone),
  );
  return ok(result.items, { meta: result.meta });
});

/** POST /api/tasks — 创建；父子关系非法返回 400，项目不存在返回 404。 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = createTaskSchema.parse(await readJsonBody(req));
  const created = await taskService.create(input, createOwnerContext(owner.timezone));
  return ok(created, { status: 201 });
});
