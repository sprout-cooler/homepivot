import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.HOMEPIVOT_API_URL ?? "http://127.0.0.1:8787";

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/ws": { target: apiTarget, ws: true }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});
