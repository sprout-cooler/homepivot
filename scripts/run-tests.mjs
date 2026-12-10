import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const tmp = resolve(root, ".tmp");
mkdirSync(tmp, { recursive: true });
process.env.TMPDIR = tmp;
process.env.TEMP = tmp;
process.env.TMP = tmp;

const result = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["vitest", "run", "--pool=forks", "--no-file-parallelism"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32"
});
process.exit(result.status ?? 1);
