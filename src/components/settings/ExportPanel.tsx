"use client";

import { useId, useState } from "react";
import {
  EXPORT_DATASETS,
  EXPORT_DATASET_LABELS,
  type ExportDataset,
} from "@/modules/export/schema";

const DOWNLOAD_LINK_CLASS =
  "border-border bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium transition-colors";

/** 设置页「数据导出」：全部是原生下载链接，不经过前端请求。 */
export function ExportPanel() {
  const selectId = useId();
  const [dataset, setDataset] = useState<ExportDataset>("projects");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <a
          href="/api/export?format=json"
          download
          className={DOWNLOAD_LINK_CLASS}
          data-testid="export-json"
        >
          下载 JSON 全量备份（可导入）
        </a>
        <a
          href="/api/export?format=markdown"
          download
          className={DOWNLOAD_LINK_CLASS}
          data-testid="export-markdown"
        >
          下载 Markdown 摘要
        </a>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor={selectId} className="text-ink block text-sm font-medium">
            CSV 数据集
          </label>
          <select
            id={selectId}
            value={dataset}
            onChange={(event) => setDataset(event.target.value as ExportDataset)}
            className="border-border bg-surface text-ink min-h-11 rounded-md border px-3 text-sm focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {EXPORT_DATASETS.map((value) => (
              <option key={value} value={value}>
                {EXPORT_DATASET_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <a
          href={`/api/export?format=csv&dataset=${dataset}`}
          download
          className={DOWNLOAD_LINK_CLASS}
          data-testid="export-csv"
        >
          下载 CSV
        </a>
      </div>

      <p className="text-ink-subtle text-xs leading-relaxed">
        JSON 含全部个人数据，请妥善保管。导出不包含登录密码、会话、登录限速与审计记录；
        CSV 与 Markdown 只读展示，不能用于恢复数据。
      </p>
    </div>
  );
}
