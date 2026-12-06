/**
 * Markdown 摘要（只读，不用于导入）。
 * 表格单元格内的 `|` 与换行必须转义，否则会撑破表格结构。
 */

export type MarkdownTable = {
  title: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
};

export function escapeMarkdownCell(value: string): string {
  return value.replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

export function renderMarkdownTable(table: MarkdownTable): string {
  const header = `| ${table.headers.map(escapeMarkdownCell).join(" | ")} |`;
  const divider = `| ${table.headers.map(() => "---").join(" | ")} |`;
  if (table.rows.length === 0) {
    return [`### ${table.title}`, "", header, divider, "", "暂无数据", ""].join("\n");
  }
  const rows = table.rows.map(
    (row) => `| ${row.map((cell) => escapeMarkdownCell(cell)).join(" | ")} |`,
  );
  return [`### ${table.title}`, "", header, divider, ...rows, ""].join("\n");
}

export function buildMarkdownDocument({
  exportedAt,
  timeZone,
  appVersion,
  counts,
  tables,
}: {
  exportedAt: string;
  timeZone: string;
  appVersion: string;
  counts: readonly { label: string; count: number }[];
  tables: readonly MarkdownTable[];
}): string {
  const countTable = renderMarkdownTable({
    title: "各域计数",
    headers: ["数据", "条数"],
    rows: counts.map((item) => [item.label, String(item.count)]),
  });

  return [
    "# Personal OS 数据摘要",
    "",
    `- 生成时间：${exportedAt}`,
    `- 时区：${timeZone}`,
    `- 应用版本：${appVersion}`,
    "- 说明：本文件只读展示，不用于导入；完整备份请下载 JSON。",
    "",
    countTable,
    ...tables.map((table) => renderMarkdownTable(table)),
  ].join("\n");
}
