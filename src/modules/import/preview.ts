import { IMPORT_TABLE_ORDER, importPayloadSchema } from "./schema";
import type { ImportIssue, ImportPreview } from "./types";
import { validateImportReferences } from "./validate";

const MAX_ERRORS = 20;

function deriveVersion(input: unknown): number {
  if (typeof input === "object" && input !== null && "version" in input) {
    const value = (input as { version?: unknown }).version;
    if (typeof value === "number" && Number.isInteger(value)) {
      return value;
    }
  }
  return 0;
}

function zodIssues(issues: readonly { path: PropertyKey[]; message: string }[]): ImportIssue[] {
  return issues.slice(0, MAX_ERRORS).map((issue) => ({
    path: issue.path.length === 0 ? "(根)" : issue.path.map(String).join("."),
    message: issue.message,
  }));
}

/**
 * 纯函数预览：只做 schema + 引用完整性校验，不访问数据库。
 * `existingRows` 由服务层查库后传入，便于单测。
 */
export function evaluateImport(input: unknown, existingRows: number): ImportPreview {
  const parsed = importPayloadSchema.safeParse(input);
  const existing = { totalBusinessRows: existingRows };

  if (!parsed.success) {
    return {
      valid: false,
      version: deriveVersion(input),
      counts: {},
      existing,
      errors: zodIssues(parsed.error.issues),
      warnings: [],
    };
  }

  const counts: Record<string, number> = {};
  for (const table of IMPORT_TABLE_ORDER) {
    counts[table] = parsed.data.data[table].length;
  }

  const warnings: string[] = [];
  if (parsed.data.data.owner !== null) {
    warnings.push("owner 账号信息不导入，当前账户保持不变。");
  }

  const errors = validateImportReferences(parsed.data.data);
  if (errors.length > 0) {
    return {
      valid: false,
      version: parsed.data.version,
      counts,
      existing,
      errors: errors.slice(0, MAX_ERRORS),
      warnings,
    };
  }

  return {
    valid: true,
    version: parsed.data.version,
    counts,
    existing,
    errors: [],
    warnings,
  };
}
