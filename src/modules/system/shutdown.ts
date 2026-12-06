/**
 * 进程关闭的纯调度逻辑（无 Prisma / 无 process 依赖，便于单测）。
 *
 * 顺序要求：
 * 1. 先让 HTTP 响应有机会写回（调用方用 `delayMs` 延迟）；
 * 2. 断开数据库连接；
 * 3. 无论断开成功与否，最终都以 0 退出。
 *
 * 不在这里直接 `process.exit`，由调用方注入，避免测试真的杀掉进程。
 */

export type ShutdownDeps = {
  disconnect: () => Promise<void>;
  exit: (code: number) => void;
  /** 默认 800ms：给响应写回留时间，又不会让用户等太久。 */
  delayMs?: number;
  /** 可注入的定时器，测试用。 */
  setTimer?: (callback: () => void, ms: number) => unknown;
};

const DEFAULT_DELAY_MS = 800;

/** 实际执行关闭：断开失败也必须退出，否则会留下一个半死的服务。 */
export async function performShutdown(deps: Pick<ShutdownDeps, "disconnect" | "exit">): Promise<void> {
  try {
    await deps.disconnect();
  } catch {
    // SQLite 连接关闭失败不阻塞退出；数据文件本身不会被破坏
  } finally {
    deps.exit(0);
  }
}

/** 延迟触发关闭；返回 void，调用方（Route Handler）无需等待。 */
export function scheduleShutdown(deps: ShutdownDeps): void {
  const setTimer = deps.setTimer ?? setTimeout;
  setTimer(() => {
    void performShutdown(deps);
  }, deps.delayMs ?? DEFAULT_DELAY_MS);
}
