import { describe, expect, it } from "vitest";
import { CSV_EOL, UTF8_BOM, escapeCsvField, toCsv } from "@/modules/export/csv";
import {
  buildMarkdownDocument,
  escapeMarkdownCell,
  renderMarkdownTable,
} from "@/modules/export/markdown";
import { exportQuerySchema } from "@/modules/export/schema";

describe("CSV — RFC 4180 与 Excel 兼容", () => {
  it("普通字段不加引号，含逗号/引号/换行的字段加引号并翻倍双引号", () => {
    expect(escapeCsvField("普通")).toBe("普通");
    expect(escapeCsvField(42)).toBe("42");
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField("a,b")).toBe('"a,b"');
    expect(escapeCsvField('说 "你好"')).toBe('"说 ""你好"""');
    expect(escapeCsvField("第一行\n第二行")).toBe('"第一行\n第二行"');
    expect(escapeCsvField("回车\r换行")).toBe('"回车\r换行"');
  });

  it("整份 CSV 带 UTF-8 BOM、CRLF 行尾与末尾换行", () => {
    const csv = toCsv(["名称", "备注"], [["甲", "含,逗号"], ["乙", ""]]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toBe(
      `${UTF8_BOM}名称,备注${CSV_EOL}甲,"含,逗号"${CSV_EOL}乙,${CSV_EOL}`,
    );
    expect(csv.includes("\r\n")).toBe(true);
  });
});

describe("Markdown — 表格转义与空态", () => {
  it("单元格里的竖线与换行被转义，不撑破表格", () => {
    expect(escapeMarkdownCell("a|b")).toBe("a\\|b");
    expect(escapeMarkdownCell("第一行\n第二行")).toBe("第一行 第二行");
  });

  it("空数据集输出「暂无数据」，文档包含计数与各分区标题", () => {
    const table = renderMarkdownTable({ title: "项目", headers: ["名称"], rows: [] });
    expect(table).toContain("### 项目");
    expect(table).toContain("暂无数据");

    const document = buildMarkdownDocument({
      exportedAt: "2026-12-06T01:00:00.000Z",
      timeZone: "Asia/Shanghai",
      appVersion: "0.1.0",
      counts: [{ label: "项目", count: 2 }],
      tables: [
        { title: "项目", headers: ["名称"], rows: [["交付 A", "含|竖线"]] },
      ],
    });
    expect(document).toContain("# Personal OS 数据摘要");
    expect(document).toContain("- 时区：Asia/Shanghai");
    expect(document).toContain("| 项目 | 2 |");
    expect(document).toContain("| 交付 A | 含\\|竖线 |");
  });
});

describe("导出查询参数", () => {
  it("json/markdown 不带 dataset；csv 必带", () => {
    expect(exportQuerySchema.safeParse({ format: "json" }).success).toBe(true);
    expect(exportQuerySchema.safeParse({ format: "markdown" }).success).toBe(true);
    expect(exportQuerySchema.safeParse({ format: "csv" }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: "csv", dataset: "tasks" }).success).toBe(true);
    expect(exportQuerySchema.safeParse({ format: "json", dataset: "tasks" }).success).toBe(false);
  });

  it("未知 format / dataset 与多余字段被拒绝", () => {
    expect(exportQuerySchema.safeParse({ format: "xml" }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: "csv", dataset: "unknown" }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: "json", extra: 1 }).success).toBe(false);
  });
});
