/**
 * 标签解析与摘要（纯函数，可单测）。
 *
 * Memos 的 tags 在不同版本可能是 `string[]` 或 `{ name }[]`；这里统一成
 * 去 `#`、去空白、保序去重的字符串数组。标签只代表用户显式分类，
 * 不参与任何 AI 推断统计。
 */

type RawTag = string | { name?: unknown } | null | undefined;

export function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, "").trim();
}

export function parseMemosTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of raw as RawTag[]) {
    const candidate =
      typeof item === "string"
        ? item
        : typeof item === "object" && item !== null && typeof item.name === "string"
          ? item.name
          : "";
    const tag = normalizeTag(candidate);
    if (tag === "") {
      continue;
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function parseTagsJson(raw: string | null | undefined): string[] {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return [];
  }
  try {
    return parseMemosTags(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function matchesTag(tags: readonly string[], wanted: string): boolean {
  const target = normalizeTag(wanted).toLowerCase();
  if (target === "") {
    return true;
  }
  return tags.some((tag) => tag.toLowerCase() === target);
}

/** 列表摘要：去掉常见 Markdown 标记、压缩空白，不改变原文存储。 */
export function entrySummary(content: string, maxLength = 180): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~`|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= maxLength) {
    return plain;
  }
  return `${plain.slice(0, maxLength)}…`;
}

export function countTagOccurrences(tagsList: readonly (readonly string[])[]): {
  tag: string;
  count: number;
}[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const tags of tagsList) {
    for (const tag of tags) {
      const key = tag.toLowerCase();
      const entry = counts.get(key);
      if (entry === undefined) {
        counts.set(key, { tag, count: 1 });
      } else {
        entry.count += 1;
      }
    }
  }
  return [...counts.values()].sort(
    (left, right) => right.count - left.count || left.tag.localeCompare(right.tag),
  );
}

/**
 * 领域识别只认显式标签；未识别统一归入 LIFE，并在 UI 标明来源是「用户标签」。
 * 不做关键词猜测，避免把 AI/规则推断当成统计事实。
 */
export const DIARY_DOMAIN_TAGS: Record<string, string> = {
  work: "工作",
  "工作": "工作",
  learning: "学习",
  study: "学习",
  "学习": "学习",
  fitness: "健身",
  workout: "健身",
  "健身": "健身",
  life: "生活",
  personal: "生活",
  "生活": "生活",
  mood: "情绪",
  emotion: "情绪",
  "情绪": "情绪",
  reflection: "反思",
  review: "反思",
  "反思": "反思",
  goal: "目标",
  goals: "目标",
  "目标": "目标",
};

export function domainFromTags(tags: readonly string[]): { key: string; label: string } {
  for (const tag of tags) {
    const label = DIARY_DOMAIN_TAGS[tag.toLowerCase()];
    if (label !== undefined) {
      return { key: label, label };
    }
  }
  return { key: "未分类", label: "未分类" };
}
