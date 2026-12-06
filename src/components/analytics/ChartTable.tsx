import type { ReactNode } from "react";

/** 图表下方"可核对"的数据表替代（A03）。任何图表都必须给一份。 */
export function ChartTable({
  caption,
  headers,
  rows,
}: {
  caption: string;
  headers: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}) {
  if (rows.length === 0) {
    return null;
  }

  return (
    <details className="mt-3">
      <summary className="text-ink-muted min-h-11 cursor-pointer text-sm leading-[44px] select-none">
        查看数据表
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-border text-ink-subtle border-b text-xs">
              {headers.map((header) => (
                <th key={header} scope="col" className="py-2 pr-3 font-medium">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="text-ink py-2 pr-3 whitespace-nowrap">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
