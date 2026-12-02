import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      // 日志统一走 src/lib/logger.ts（phase0-design.md §11.8）
      "no-console": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // 运维/CLI 脚本面向终端输出；测试需要 spy console 来断言日志内容
    files: ["scripts/**/*.ts", "tests/**/*.ts"],
    rules: {
      "no-console": "off",
    },
  },
  {
    // 错误边界是客户端组件，拿不到 server-only 的 logger，只能打到浏览器控制台。
    // 这是 Next 官方推荐做法，且错误详情**不会**渲染到页面上。
    files: ["src/app/error.tsx", "src/app/global-error.tsx"],
    rules: {
      "no-console": "off",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/generated/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);
