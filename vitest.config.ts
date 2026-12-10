import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    cache: false,
    // 只跑源码目录下的测试：infra/fnos/app 是打包时复制的运行负载副本，
    // 里面含有同名测试文件，运行它们只会重复执行并造成误判。
    include: ["apps/**/test/**/*.test.ts", "packages/**/test/**/*.test.ts"],
    exclude: ["infra/**", "node_modules/**", "**/dist/**"],
    server: {
      deps: {
        external: ["node:sqlite"]
      }
    }
  },
  ssr: {
    external: ["node:sqlite"]
  }
});
