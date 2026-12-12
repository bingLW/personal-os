import { createHash } from "node:crypto";
import { parseMemosTags } from "./tags";

/**
 * 日记内容哈希与稳定序列化（纯函数，可单测）。
 *
 * 哈希覆盖「正文 + 排序后的标签 + 三个时间」。只要用户修改了正文、标签或
 * Memos 时间，hash 就会变化；同步时据此区分 created/updated/unchanged。
 */

export type HashableMemo = {
  content: string;
  tags: readonly string[];
  createTime: string;
  updateTime: string;
  displayTime: string | null;
};

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonical(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
}

export function computeDiaryContentHash(memo: HashableMemo): string {
  const payload = {
    content: memo.content,
    tags: [...memo.tags].map((tag) => tag.toLowerCase()).sort(),
    createTime: memo.createTime,
    updateTime: memo.updateTime,
    displayTime: memo.displayTime,
  };
  return createHash("sha256").update(canonical(payload), "utf8").digest("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** 从 tagsJson 安全解析，供同步比较使用。 */
export function tagsFromJson(raw: string | null | undefined): string[] {
  if (raw === null || raw === undefined) {
    return [];
  }
  try {
    return parseMemosTags(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}
