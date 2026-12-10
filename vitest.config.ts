import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    cache: false,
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
