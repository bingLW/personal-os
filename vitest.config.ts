import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

/**
 * 单元测试配置：纯函数、不连库、不联网。
 * 集成测试见 vitest.integration.config.ts。
 */
export default defineConfig({
  plugins: [tsconfigPaths()],
  resolve: {
    alias: {
      // `server-only` 在 Node 环境（vitest）下会抛错，测试时替换为空模块。
      // 生产构建仍由 Next 的 react-server 条件保证服务端隔离。
      "server-only": fileURLToPath(new URL("./tests/helpers/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["./tests/helpers/setup-env.ts"],
    globals: false,
    reporters: ["default"],
  },
});
