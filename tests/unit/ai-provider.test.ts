import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  createOpenAiCompatibleProvider,
  type FetchImpl,
  type OpenAiCompatibleConfig,
} from "@/server/ai/provider";

const CONFIG: OpenAiCompatibleConfig = {
  baseUrl: "https://api.example.com/v1",
  apiKey: "sk-test-secret",
  model: "test-model",
  timeoutMs: 20000,
};

const REQUEST = {
  messages: [
    { role: "system" as const, content: "system instruction" },
    { role: "user" as const, content: '{"data":{"x":1}}' },
  ],
  maxOutputTokens: 512,
};

function jsonResponse(payload: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function expectAppError(error: unknown): AppError {
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe("createOpenAiCompatibleProvider", () => {
  it("请求体包含 model / messages / temperature=0 / max_tokens / stream=false，且带 Bearer Key", async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () =>
      jsonResponse({ choices: [{ message: { content: "  hello  " } }] }),
    );
    const provider = createOpenAiCompatibleProvider(CONFIG, fetchImpl);
    const controller = new AbortController();

    const result = await provider.complete(REQUEST, controller.signal);

    expect(result).toEqual({ text: "hello" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "content-type": "application/json",
      authorization: "Bearer sk-test-secret",
    });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "test-model",
      temperature: 0,
      max_tokens: 512,
      stream: false,
    });
    expect(body["messages"]).toEqual(REQUEST.messages);
  });

  it("上游 429 → RATE_LIMITED，并采用 retry-after 秒数", async () => {
    const fetchImpl: FetchImpl = async () =>
      new Response("{}", {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "12" },
      });
    const provider = createOpenAiCompatibleProvider(CONFIG, fetchImpl);

    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(12);
  });

  it("上游 401 → AI_UNAVAILABLE（503），且错误信息不含 Key", async () => {
    const fetchImpl: FetchImpl = async () =>
      new Response('{"error":"invalid key sk-test-secret"}', {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    const provider = createOpenAiCompatibleProvider(CONFIG, fetchImpl);

    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_UNAVAILABLE");
    expect(error.status).toBe(503);
    expect(error.message).toContain("鉴权");
    expect(JSON.stringify({ message: error.message, details: error.details })).not.toContain(
      "sk-test-secret",
    );
  });

  it("上游 5xx → AI_UNAVAILABLE，details 只带状态码", async () => {
    const fetchImpl: FetchImpl = async () =>
      new Response("{}", { status: 502, headers: { "content-type": "application/json" } });
    const provider = createOpenAiCompatibleProvider(CONFIG, fetchImpl);

    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_UNAVAILABLE");
    expect(error.details).toEqual({ upstreamStatus: 502 });
  });

  it("网络异常 → AI_UNAVAILABLE", async () => {
    const fetchImpl: FetchImpl = async () => {
      throw new TypeError("fetch failed");
    };
    const provider = createOpenAiCompatibleProvider(CONFIG, fetchImpl);

    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_UNAVAILABLE");
    expect(error.message).toContain("网络");
  });

  it("超时 → AI_UNAVAILABLE", async () => {
    const fetchImpl: FetchImpl = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const provider = createOpenAiCompatibleProvider({ ...CONFIG, timeoutMs: 10 }, fetchImpl);

    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_UNAVAILABLE");
    expect(error.message).toContain("超时");
  });

  it("空 content / 非 JSON 结构 → AI_OUTPUT_INVALID", async () => {
    const emptyProvider = createOpenAiCompatibleProvider(CONFIG, async () =>
      jsonResponse({ choices: [{ message: { content: "   " } }] }),
    );
    const emptyError = expectAppError(
      await emptyProvider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(emptyError.code).toBe("AI_OUTPUT_INVALID");

    const badShapeProvider = createOpenAiCompatibleProvider(CONFIG, async () =>
      jsonResponse({ choices: [] }),
    );
    const shapeError = expectAppError(
      await badShapeProvider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(shapeError.code).toBe("AI_OUTPUT_INVALID");
  });

  it("响应体不是合法 JSON → AI_OUTPUT_INVALID", async () => {
    const provider = createOpenAiCompatibleProvider(CONFIG, async () =>
      new Response("<html>gateway error</html>", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_OUTPUT_INVALID");
  });

  it("content-type 不是 JSON → AI_OUTPUT_INVALID", async () => {
    const provider = createOpenAiCompatibleProvider(CONFIG, async () =>
      new Response('{"choices":[]}', { status: 200, headers: { "content-type": "text/plain" } }),
    );
    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_OUTPUT_INVALID");
    expect(error.message).toContain("不是 JSON");
  });

  it("响应体超过 256KB → AI_OUTPUT_INVALID", async () => {
    const huge = "x".repeat(300 * 1024);
    const provider = createOpenAiCompatibleProvider(CONFIG, async () =>
      jsonResponse({ choices: [{ message: { content: huge } }] }),
    );
    const error = expectAppError(
      await provider.complete(REQUEST, new AbortController().signal).catch((e: unknown) => e),
    );
    expect(error.code).toBe("AI_OUTPUT_INVALID");
    expect(error.message).toContain("过大");
  });
});
