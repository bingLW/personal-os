/**
 * CSV 生成（RFC 4180）。
 *
 * - UTF-8 BOM：Excel 打开中文不乱码；
 * - CRLF 行尾；
 * - 含逗号 / 双引号 / 换行的字段整体加引号，内部双引号翻倍。
 */

export const UTF8_BOM = "\uFEFF";
export const CSV_EOL = "\r\n";

export type CsvCell = string | number | boolean | null | undefined;

function cellToString(value: CsvCell): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

export function escapeCsvField(value: CsvCell): string {
  const text = cellToString(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** 生成带 BOM 的完整 CSV 文本；表头与每行按 CRLF 连接，末尾保留一个换行。 */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [headers, ...rows].map((line) => line.map(escapeCsvField).join(","));
  return `${UTF8_BOM}${lines.join(CSV_EOL)}${CSV_EOL}`;
}
