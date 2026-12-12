import { parseMemosTags } from "./rules/tags";

/**
 * Memos API DTO → 内部标准 DTO 的映射（纯函数）。
 *
 * 只保留白名单字段：正文、标签、时间、可见性、父级、附件元数据。
 * 不把原始响应整体落库，避免无差别保存未知字段。
 */

export type MemosAttachmentDto = {
  name: string;
  type: string | null;
  size: number | null;
};

export type MemosMemoDto = {
  name: string;
  uid: string;
  content: string;
  creatorName: string | null;
  visibility: string | null;
  parentMemosName: string | null;
  tags: string[];
  attachments: MemosAttachmentDto[];
  createTime: Date;
  updateTime: Date;
  displayTime: Date | null;
  state: string | null;
  snippet: string | null;
};

export type MemosUserDto = {
  name: string;
  username: string | null;
  displayName: string | null;
};

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

function parseSize(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

export function memosUidFromName(name: string): string {
  const index = name.lastIndexOf("/");
  return index === -1 ? name : name.slice(index + 1);
}

function mapAttachments(raw: unknown): MemosAttachmentDto[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: MemosAttachmentDto[] = [];
  for (const item of raw) {
    const object = asObject(item);
    if (object === null) {
      continue;
    }
    const name = asString(object.name) ?? asString(object.filename);
    if (name === null) {
      continue;
    }
    result.push({
      name,
      type: asString(object.type),
      size: parseSize(object.size),
    });
  }
  return result;
}

/**
 * 解析单条 Memo。缺少 `name` / `createTime` 时返回 null，
 * 由客户端统一映射为 `MEMOS_API_VERSION_UNSUPPORTED`（而不是写入半条脏数据）。
 */
export function mapMemosMemo(raw: unknown): MemosMemoDto | null {
  const object = asObject(raw);
  if (object === null) {
    return null;
  }
  const name = asString(object.name);
  const createTime = parseDate(object.createTime);
  const updateTime = parseDate(object.updateTime) ?? createTime;
  if (name === null || createTime === null || updateTime === null) {
    return null;
  }
  if (!name.startsWith("memos/")) {
    return null;
  }

  return {
    name,
    uid: memosUidFromName(name),
    content: typeof object.content === "string" ? object.content : "",
    creatorName: asString(object.creator),
    visibility: asString(object.visibility),
    parentMemosName: asString(object.parent),
    tags: parseMemosTags(object.tags),
    attachments: mapAttachments(object.attachments),
    createTime,
    updateTime,
    displayTime: parseDate(object.displayTime),
    state: asString(object.state),
    snippet: asString(object.snippet),
  };
}

export function mapMemosUser(raw: unknown): MemosUserDto | null {
  const object = asObject(raw);
  if (object === null) {
    return null;
  }
  const name = asString(object.name);
  if (name === null) {
    return null;
  }
  return {
    name,
    username: asString(object.username),
    displayName: asString(object.displayName),
  };
}
