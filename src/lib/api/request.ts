import type { NextRequest } from "next/server";
import { AppError } from "@/lib/errors/app-error";

/**
 * 统一解析 JSON 请求体。
 *
 * 非法 JSON 归一为 400 `VALIDATION_FAILED`，而不是让 `SyntaxError` 冒到 500。
 */
export async function readJsonBody(req: NextRequest): Promise<unknown> {
  try {
    return (await req.json()) as unknown;
  } catch {
    throw AppError.validation("请求体必须是合法 JSON");
  }
}

/**
 * 带大小上限的 JSON 请求体（导入用）。
 *
 * 先看 `content-length`，再按实际读取的文本长度兜底；
 * 超出上限时明确拒绝，不把大文件读进内存再解析。
 */
export async function readJsonBodyWithLimit(
  req: NextRequest,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw AppError.validation(tooLargeMessage);
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    throw AppError.validation("读取请求体失败");
  }

  if (text.length > maxBytes) {
    throw AppError.validation(tooLargeMessage);
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw AppError.validation("请求体必须是合法 JSON");
  }
}
