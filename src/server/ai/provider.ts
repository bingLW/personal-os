import "server-only";
import { AppError } from "@/lib/errors/app-error";

/**
 * OpenAI 兼容 Chat Completions 适配器（Phase 4 / P4-D1）。
 *
 * 只做一件事：把 messages 发给 `POST {baseUrl}/chat/completions`，取回纯文本。
 * 所有失败都归一为 `AppError`（P4-D3 / §1.2）：
 * - 超时 / 网络 / 5xx / 401 / 403 / 其它 4xx → `AI_UNAVAILABLE`（503）
 * - 上游 429 → `RATE_LIMITED`（429，带 retryAfterSeconds）
 * - 空 content / 非 JSON / 超大响应 → `AI_OUTPUT_INVALID`（502）
 *
 * 硬约束：错误 `cause` 只带状态码，不带响应体（可能回显 prompt）与 Authorization。
 */

export type ChatMessage = { role: "system" | "user"; content: string };

export type CompletionRequest = {
  messages: ChatMessage[];
  maxOutputTokens: number;
  temperature?: number;
};

export type CompletionResult = { text: string };

export interface AiProvider {
  complete(req: CompletionRequest, signal: AbortSignal): Promise<CompletionResult>;
}

export type OpenAiCompatibleConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
};

export type FetchImpl = (input: string, init: RequestInit) => Promise<Response>;

const MAX_RESPONSE_BYTES = 256 * 1024;
const DEFAULT_RETRY_AFTER_SECONDS = 30;

function parseRetryAfter(header: string | null): number {
  if (header === null) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds);
  }
  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    return Math.max(1, Math.ceil((date - Date.now()) / 1000));
  }
  return DEFAULT_RETRY_AFTER_SECONDS;
}

/** 有上限地读取响应体；超限立即取消流，不把大响应读进内存。 */
async function readTextLimited(response: Response): Promise<string> {
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw AppError.aiOutputInvalid("AI 响应过大，已中止");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function mapHttpError(status: number, retryAfter: string | null, cause: unknown): AppError {
  if (status === 429) {
    return AppError.rateLimited(parseRetryAfter(retryAfter));
  }
  if (status === 401 || status === 403) {
    return AppError.aiUnavailable("AI 服务鉴权失败，请检查服务端配置", undefined, cause);
  }
  if (status >= 500) {
    return AppError.aiUnavailable("AI 服务暂时不可用", { upstreamStatus: status }, cause);
  }
  return AppError.aiUnavailable("AI 服务拒绝了请求", { upstreamStatus: status }, cause);
}

function extractContent(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const first: unknown = choices[0];
  if (typeof first !== "object" || first === null) {
    return null;
  }
  const message = (first as { message?: unknown }).message;
  if (typeof message !== "object" || message === null) {
    return null;
  }
  const content = (message as { content?: unknown }).content;
  if (typeof content !== "string") {
    return null;
  }
  const trimmed = content.trim();
  return trimmed === "" ? null : trimmed;
}

export function createOpenAiCompatibleProvider(
  config: OpenAiCompatibleConfig,
  fetchImpl: FetchImpl = (input, init) => fetch(input, init),
): AiProvider {
  const endpoint = `${config.baseUrl}/chat/completions`;

  return {
    async complete(req, signal) {
      const timeoutSignal = AbortSignal.timeout(config.timeoutMs);
      const combined = AbortSignal.any([signal, timeoutSignal]);
      const cause = new Error("AI provider request failed");

      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages: req.messages,
            temperature: req.temperature ?? 0,
            max_tokens: req.maxOutputTokens,
            stream: false,
          }),
          signal: combined,
        });
      } catch (error) {
        if (combined.aborted) {
          throw AppError.aiUnavailable("AI 响应超时，请重试", undefined, cause);
        }
        throw AppError.aiUnavailable("AI 服务网络不可用", undefined, error);
      }

      if (!response.ok) {
        throw mapHttpError(response.status, response.headers.get("retry-after"), cause);
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/json")) {
        throw AppError.aiOutputInvalid("AI 返回的不是 JSON");
      }

      const text = await readTextLimited(response);
      let payload: unknown;
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        throw AppError.aiOutputInvalid("AI 返回内容不是合法 JSON");
      }

      const content = extractContent(payload);
      if (content === null) {
        throw AppError.aiOutputInvalid("AI 返回内容为空或格式不符");
      }
      return { text: content };
    },
  };
}
