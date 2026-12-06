import { z } from "zod";

export const EXPORT_FORMATS = ["json", "csv", "markdown"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_DATASETS = [
  "projects",
  "tasks",
  "milestones",
  "raid-items",
  "work-logs",
  "captures",
  "workout-sessions",
  "body-metrics",
  "learning-goals",
  "study-sessions",
] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export const EXPORT_DATASET_LABELS: Record<ExportDataset, string> = {
  projects: "项目",
  tasks: "任务",
  milestones: "里程碑",
  "raid-items": "RAID 条目",
  "work-logs": "工作日志",
  captures: "快速记录",
  "workout-sessions": "训练记录",
  "body-metrics": "身体指标",
  "learning-goals": "学习目标",
  "study-sessions": "学习记录",
};

/** `GET /api/export` 的查询参数；CSV 必须带 dataset，其它格式不接受 dataset。 */
export const exportQuerySchema = z
  .object({
    format: z.enum(EXPORT_FORMATS),
    dataset: z.enum(EXPORT_DATASETS).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.format === "csv" && value.dataset === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["dataset"],
        message: "CSV 导出必须指定 dataset",
      });
    }
    if (value.format !== "csv" && value.dataset !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["dataset"],
        message: "只有 CSV 导出可以指定 dataset",
      });
    }
  });

export type ExportQuery = z.infer<typeof exportQuerySchema>;

/** 导出文件版本；导入按此判断兼容性。 */
export const EXPORT_FORMAT_ID = "personal-os-export";
export const EXPORT_VERSION = 1;
