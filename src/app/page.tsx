/**
 * 根路径。
 *
 * Phase 0 / T01 阶段：仅证明工程可构建、可访问（HTTP 200）。
 * T06 会把它改为「按 setup 状态分流」：未初始化 → /setup，已初始化且未登录 → /login，
 * 已登录 → /dashboard。
 */
export default function RootPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6 py-16">
      <p className="text-ink-subtle text-sm tracking-wide uppercase">Personal OS</p>
      <h1 className="text-ink text-3xl font-semibold">工程底座已就绪</h1>
      <p className="text-ink-muted text-base leading-relaxed">
        Phase 0 正在施工中。当前版本只包含工程脚手架、数据层与认证内核，业务页面尚未实现。
      </p>
    </main>
  );
}
