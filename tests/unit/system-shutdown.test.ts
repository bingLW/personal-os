import { describe, expect, it, vi } from "vitest";
import { performShutdown, scheduleShutdown } from "@/modules/system/shutdown";
import { shutdownInputSchema } from "@/modules/system/schemas";

describe("performShutdown", () => {
  it("先断开数据库，再以 0 退出", async () => {
    const order: string[] = [];
    await performShutdown({
      disconnect: async () => {
        order.push("disconnect");
      },
      exit: (code) => {
        order.push(`exit:${code}`);
      },
    });

    expect(order).toEqual(["disconnect", "exit:0"]);
  });

  it("断开失败也必须退出，不留下半死服务", async () => {
    const exit = vi.fn();
    await performShutdown({
      disconnect: async () => {
        throw new Error("db already gone");
      },
      exit,
    });

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });
});

describe("scheduleShutdown", () => {
  it("默认延迟 800ms，且延迟前不退出", () => {
    const exit = vi.fn();
    let scheduled: (() => void) | undefined;
    let scheduledMs: number | undefined;

    scheduleShutdown({
      disconnect: async () => undefined,
      exit,
      setTimer: (callback, ms) => {
        scheduled = callback;
        scheduledMs = ms;
        return 0;
      },
    });

    expect(scheduledMs).toBe(800);
    expect(exit).not.toHaveBeenCalled();
    expect(scheduled).toBeTypeOf("function");
  });

  it("定时器触发后执行关闭，且只退出一次", async () => {
    const exit = vi.fn();
    let scheduled: (() => void) | undefined;

    scheduleShutdown({
      disconnect: async () => undefined,
      exit,
      delayMs: 10,
      setTimer: (callback) => {
        scheduled = callback;
        return 0;
      },
    });

    scheduled?.();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe("shutdownInputSchema", () => {
  it("接受 confirmation=shutdown", () => {
    expect(shutdownInputSchema.safeParse({ confirmation: "shutdown" }).success).toBe(true);
  });

  it("拒绝空 body 或错误字面量", () => {
    expect(shutdownInputSchema.safeParse({}).success).toBe(false);
    expect(shutdownInputSchema.safeParse({ confirmation: "stop" }).success).toBe(false);
  });

  it("拒绝多余字段（strict）", () => {
    expect(
      shutdownInputSchema.safeParse({ confirmation: "shutdown", force: true }).success,
    ).toBe(false);
  });
});
