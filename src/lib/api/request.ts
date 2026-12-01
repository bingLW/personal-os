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
