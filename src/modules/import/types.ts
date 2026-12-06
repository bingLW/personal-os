/** 导入预览 / 应用的共享类型（不依赖 zod schema，避免循环引用）。 */

export type ImportIssue = { path: string; message: string };

export type ImportPreview = {
  valid: boolean;
  version: number;
  counts: Record<string, number>;
  existing: { totalBusinessRows: number };
  errors: ImportIssue[];
  warnings: string[];
};

export type ImportApplyResult = {
  counts: Record<string, number>;
  total: number;
};
