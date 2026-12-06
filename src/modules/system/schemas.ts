import { z } from "zod";

/**
 * 关闭系统的请求体。
 *
 * 额外的字面量确认不是安全边界（会话 + 同源校验才是），
 * 而是防止误触：任何脚本化/误发的空 body 都不能触发进程退出。
 */
export const shutdownInputSchema = z
  .object({
    confirmation: z.literal("shutdown"),
  })
  .strict();

export type ShutdownInput = z.infer<typeof shutdownInputSchema>;
