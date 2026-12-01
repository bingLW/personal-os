import { NextResponse } from "next/server";

/**
 * GET /api/health — 最小健康检查。
 *
 * T01：返回静态 ok，用于证明路由可访问、standalone 构建可用。
 * T09 会升级为「真实 DB 查询 + 迁移状态」，届时响应体为
 * `{ data: { status: "ok", db: "ok", version: "0.1.0" } }`。
 */
export function GET() {
  return NextResponse.json({ data: { status: "ok" } });
}
