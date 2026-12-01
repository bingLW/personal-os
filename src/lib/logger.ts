import { serverEnv } from "@/lib/env";

type LogFields = Record<string, unknown>;

const LEVEL_WEIGHT = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
} as const;

type LogLevel = keyof typeof LEVEL_WEIGHT;

const MIN_LEVEL: LogLevel = serverEnv.LOG_LEVEL;

/** 需要脱敏的字段名（大小写不敏感，子串匹配，覆盖 passwordHash / tokenHash 等变体）。 */
const SENSITIVE_KEY_PATTERN = /(password|passwd|token|secret|authorization|cookie|api[_-]?key)/i;

const REDACTED = "[REDACTED]";
const MAX_REDACT_DEPTH = 8;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 递归脱敏。
 *
 * `password` / `passwordHash` / `token` / `tokenHash` / `authorization` /
 * `cookie` / `secret` / `apiKey` 等字段的值替换为 `"[REDACTED]"`。
 * 对循环引用安全（用 WeakSet 记录已访问对象），深度上限 8 层。
 */
export function redact(value: unknown): unknown {
  return redactInternal(value, new WeakSet<object>(), 0);
}

function redactInternal(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (depth > MAX_REDACT_DEPTH) {
    return "[TRUNCATED]";
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[CIRCULAR]";
    }
    seen.add(value);
    return value.map((item) => redactInternal(item, seen, depth + 1));
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  if (isPlainObject(value)) {
    if (seen.has(value)) {
      return "[CIRCULAR]";
    }
    seen.add(value);

    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? REDACTED
        : redactInternal(item, seen, depth + 1);
    }
    return output;
  }

  return value;
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_WEIGHT[level] >= LEVEL_WEIGHT[MIN_LEVEL];
}

function emit(level: LogLevel, msg: string, fields?: LogFields): void {
  if (!shouldLog(level)) {
    return;
  }

  const payload: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    msg,
  };

  if (fields !== undefined) {
    const safe = redact(fields);
    if (isPlainObject(safe)) {
      Object.assign(payload, safe);
    }
  }

  // 唯一允许直接写 stdout/stderr 的地方（eslint no-console 的唯一豁免点）。
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(payload));
}

/**
 * 结构化日志（JSON 行）。
 *
 * 硬约束（phase0-design.md §4.2）：永不记录密码明文、`passwordHash`、
 * session token、`tokenHash`、`AUTH_SECRET`、Cookie 头、完整请求体。
 */
export const logger = {
  debug(msg: string, fields?: LogFields): void {
    emit("debug", msg, fields);
  },
  info(msg: string, fields?: LogFields): void {
    emit("info", msg, fields);
  },
  warn(msg: string, fields?: LogFields): void {
    emit("warn", msg, fields);
  },
  error(msg: string, error?: unknown, fields?: LogFields): void {
    const merged: LogFields = { ...fields };

    if (error !== undefined) {
      if (error instanceof Error) {
        merged["errorName"] = error.name;
        merged["errorMessage"] = error.message;
        // 生产/测试环境永不记录 stack；仅开发环境保留，便于定位。
        if (serverEnv.NODE_ENV === "development" && error.stack !== undefined) {
          merged["stack"] = error.stack;
        }
      } else {
        merged["errorValue"] = error;
      }
    }

    emit("error", msg, merged);
  },
};
