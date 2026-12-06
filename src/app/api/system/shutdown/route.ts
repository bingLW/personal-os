import { withOwner } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/request";
import { logger } from "@/lib/logger";
import { shutdownInputSchema } from "@/modules/system/schemas";
import { scheduleShutdown } from "@/modules/system/shutdown";
import { prisma } from "@/server/db/client";

/**
 * POST /api/system/shutdown — 关闭整个 Personal OS 服务。
 *
 * 安全边界：
 * - `withOwner`：同源校验 + 有效会话，未登录一律 401；
 * - 请求体必须带 `{ confirmation: "shutdown" }`：误发空 body 不会触发退出。
 *
 * 响应先返回 202，延迟后再断开 SQLite 并 `process.exit(0)`：
 * 否则浏览器只能看到连接被重置，无法区分“成功关闭”和“服务崩溃”。
 *
 * 注意：Docker 的 `restart: unless-stopped` 会在进程退出后自动拉起容器；
 * 容器部署应使用宿主机 `docker compose stop`，UI 里的提示已说明这一点。
 */
export const POST = withOwner(async ({ req, owner }) => {
  const input = shutdownInputSchema.parse(await readJsonBody(req));

  logger.info("收到关闭系统请求", { ownerId: owner.id, confirmation: input.confirmation });

  scheduleShutdown({
    disconnect: () => prisma.$disconnect(),
    exit: (code) => {
      logger.info("系统进程退出", { code });
      process.exit(code);
    },
  });

  return new Response(null, { status: 202 });
});
