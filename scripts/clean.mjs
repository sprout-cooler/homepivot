import { rmSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
for (const target of ["apps/web/dist", "coverage"]) {
  rmSync(resolve(root, target), { recursive: true, force: true });
}
console.log("已清理构建产物与覆盖率目录。");
