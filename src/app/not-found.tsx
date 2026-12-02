import Link from "next/link";

/**
 * 404 页。
 *
 * 刻意**不**提示"你是不是想找某个功能"——Phase 0 只有 `/dashboard` 和 `/settings`，
 * 猜错反而误导。只给一个明确的回首页入口。
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <p className="text-ink-subtle font-mono text-sm">404</p>
      <h1 className="text-ink mt-2 text-2xl font-semibold">页面不存在</h1>
      <p className="text-ink-muted mt-3 text-sm leading-relaxed">
        这个地址没有对应的页面。它可能是拼写错误，也可能属于尚未实现的模块。
      </p>
      <Link
        href="/"
        className="bg-accent mt-6 inline-flex min-h-12 items-center rounded-md px-5 text-base font-medium text-white"
      >
        回到首页
      </Link>
    </main>
  );
}
