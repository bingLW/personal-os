import "server-only";
import { AppError } from "@/lib/errors/app-error";
import {
  mapMemosMemo,
  mapMemosUser,
  type MemosMemoDto,
  type MemosUserDto,
} from "@/modules/diary/memos-dto";
import type { MemosConfig } from "./memos-config";

/**
 * Memos Adapter：全项目唯一拼接 Memos endpoint 的地方。
 *
 * 版本约定（26.11.x）：base path 默认 `/api`，PAT 用 `Authorization: Bearer`。
 * - 429：遵守 Retry-After，最终仍失败映射为 `RATE_LIMITED`；
 * - 5xx / 网络 / 超时：有界重试后映射为 `MEMOS_UNAVAILABLE`；
 * - 401 / 403：`MEMOS_UNAUTHORIZED`，不重试；
 * - 响应结构不符：`MEMOS_API_VERSION_UNSUPPORTED`（避免把错误路径当成空列表）。
 */

export type FetchImpl = (input: string, init: RequestInit) => Promise<Response>;

export type MemosClientDeps = {
  fetchImpl?: FetchImpl;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  retryBaseMs?: number;
  timeoutMs?: number;
};

export type ListMemosResult = {
  memos: MemosMemoDto[];
  nextPageToken: string | null;
};

export type MemosClient = {
  getCurrentUser(): Promise<MemosUserDto>;
  listMemos(input: {
    pageSize?: number;
    pageToken?: string | null;
    filter?: string | null;
  }): Promise<ListMemosResult>;
  getMemo(memosName: string): Promise<MemosMemoDto | null>;
};

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_BASE_MS = 400;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

function sleepDefault(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null) {
    return null;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    return Math.max(0, date - Date.now());
  }
  return null;
}

async function readJsonLimited(response: Response): Promise<unknown> {
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
    throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos 响应过大，已中止");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos 返回内容不是合法 JSON");
  }
}

function buildFilter(creatorName: string | null): string | null {
  if (creatorName === null) {
    return "parent == null";
  }
  return `parent == null && creator == ${JSON.stringify(creatorName)}`;
}

export function createMemosClient(config: MemosConfig, deps: MemosClientDeps = {}): MemosClient {
  if (!config.configured) {
    throw new AppError("MEMOS_UNCONFIGURED", config.error ?? "Memos 配置不完整");
  }
  const fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init));
  const sleep = deps.sleep ?? sleepDefault;
  const maxAttempts = Math.max(1, deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const retryBaseMs = Math.max(1, deps.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const root = `${config.baseUrl}${config.apiBasePath}`.replace(/\/+$/, "");

  async function request(path: string, init: RequestInit = {}): Promise<{ status: number; payload: unknown }> {
    const url = `${root}${path}`;
    let lastNetworkError: unknown = null;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "GET",
          ...init,
          headers: {
            accept: "application/json",
            authorization: `Bearer ${config.pat}`,
            ...(init.headers ?? {}),
          },
          signal: timeoutSignal,
          cache: "no-store",
        });
      } catch (error) {
        lastNetworkError = error;
        if (attempt + 1 < maxAttempts) {
          await sleep(retryBaseMs * 2 ** attempt);
          continue;
        }
        throw new AppError(
          "MEMOS_UNAVAILABLE",
          "无法连接 Memos，请检查网络与 Base URL",
          undefined,
          new Error("memos network failure"),
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          "MEMOS_UNAUTHORIZED",
          "Memos 访问令牌无效或已被撤销",
          { upstreamStatus: response.status },
        );
      }

      if (response.status === 429) {
        const waitMs = parseRetryAfter(response.headers.get("retry-after")) ?? retryBaseMs * 2 ** attempt;
        if (attempt + 1 < maxAttempts) {
          await sleep(waitMs);
          continue;
        }
        throw AppError.rateLimited(Math.max(1, Math.ceil(waitMs / 1000)));
      }

      if (response.status >= 500) {
        if (attempt + 1 < maxAttempts) {
          await sleep(retryBaseMs * 2 ** attempt);
          continue;
        }
        throw new AppError(
          "MEMOS_UNAVAILABLE",
          "Memos 服务暂时不可用",
          { upstreamStatus: response.status },
          new Error("memos upstream failure"),
        );
      }

      if (response.status === 404) {
        return { status: 404, payload: null };
      }

      if (!response.ok) {
        throw new AppError(
          "MEMOS_API_VERSION_UNSUPPORTED",
          "Memos 拒绝了请求，请检查 API 路径与版本",
          { upstreamStatus: response.status },
        );
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/json")) {
        throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos 返回的不是 JSON");
      }
      return { status: response.status, payload: await readJsonLimited(response) };
    }

    throw new AppError(
      "MEMOS_UNAVAILABLE",
      "无法连接 Memos，请稍后再试",
      undefined,
      lastNetworkError instanceof Error ? lastNetworkError : undefined,
    );
  }

  return {
    async getCurrentUser() {
      const { status, payload } = await request("/auth/me");
      if (status === 404) {
        throw new AppError(
          "MEMOS_API_VERSION_UNSUPPORTED",
          "Memos 当前用户接口不存在，请检查 API 路径",
        );
      }
      const object = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : null;
      const rawUser = object !== null && "user" in object ? object.user : payload;
      const user = mapMemosUser(rawUser);
      if (user === null) {
        throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos 当前用户响应结构不符");
      }
      return user;
    },

    async listMemos(input) {
      const pageSize = Math.min(1000, Math.max(1, input.pageSize ?? 100));
      const params = new URLSearchParams();
      params.set("pageSize", String(pageSize));
      if (input.pageToken !== null && input.pageToken !== undefined && input.pageToken !== "") {
        params.set("pageToken", input.pageToken);
      }
      const filter = input.filter ?? null;
      if (filter !== null && filter !== "") {
        params.set("filter", filter);
      }
      const { status, payload } = await request(`/memos?${params.toString()}`);
      if (status === 404) {
        throw new AppError(
          "MEMOS_API_VERSION_UNSUPPORTED",
          "Memos Memo 列表接口不存在，请检查 API 路径",
        );
      }
      const object = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : null;
      if (object === null || !Array.isArray(object.memos)) {
        throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos Memo 列表响应结构不符");
      }
      const memos: MemosMemoDto[] = [];
      for (const item of object.memos) {
        const mapped = mapMemosMemo(item);
        if (mapped === null) {
          throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos Memo 字段结构与预期不符");
        }
        memos.push(mapped);
      }
      const next = object.nextPageToken;
      return {
        memos,
        nextPageToken: typeof next === "string" && next !== "" ? next : null,
      };
    },

    async getMemo(memosName) {
      const uid = memosName.slice(memosName.lastIndexOf("/") + 1);
      if (uid === "") {
        return null;
      }
      const { status, payload } = await request(`/memos/${encodeURIComponent(uid)}`);
      if (status === 404) {
        return null;
      }
      const mapped = mapMemosMemo(payload);
      if (mapped === null) {
        throw new AppError("MEMOS_API_VERSION_UNSUPPORTED", "Memos Memo 字段结构与预期不符");
      }
      return mapped;
    },
  };
}

export function defaultTopLevelFilter(creatorName: string | null): string | null {
  return buildFilter(creatorName);
}
