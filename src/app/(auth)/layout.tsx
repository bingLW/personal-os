/**
 * 认证页布局：居中单列卡片，无导航。
 * 移动端 360px 起可用（`px-4` + `max-w-sm`）。
 */
export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="bg-canvas flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
