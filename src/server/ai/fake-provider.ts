import "server-only";
import type { AiProvider, CompletionRequest, CompletionResult } from "./provider";

/**
 * 测试用 Fake Provider（Phase 4 §1.3）。
 *
 * 按调用次序返回脚本里的结果或抛出错误；记录收到的请求供断言。
 * 只被测试文件引用，生产路径不会构造它。
 */
export type FakeProvider = AiProvider & {
  requests: CompletionRequest[];
};

export function createFakeProvider(
  script: Array<CompletionResult | Error> = [],
): FakeProvider {
  const requests: CompletionRequest[] = [];
  let cursor = 0;

  return {
    requests,
    async complete(req): Promise<CompletionResult> {
      requests.push(req);
      const item = script[cursor];
      cursor += 1;
      if (item === undefined) {
        return { text: JSON.stringify({ draft: "" }) };
      }
      if (item instanceof Error) {
        throw item;
      }
      return item;
    },
  };
}
