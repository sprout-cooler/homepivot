import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const manifestPath = join(root, "infra/fnos/manifest");
const releasesDir = join(root, "releases");
let manifest = readFileSync(manifestPath, "utf8");
const current = manifest.match(/^version=(.+)$/m)?.[1]?.trim() ?? "0.0.0";
const parts = current.split(".").map(Number);
parts[2] = (parts[2] ?? 0) + 1;
const next = parts.join(".");

if (existsSync(join(releasesDir, `homepivot_${next}_all.fpk`))) {
  throw new Error(`版本 ${next} 已存在构建产物，拒绝复用版本号`);
}

manifest = manifest.replace(/^version=.*$/m, `version=${next}`);
writeFileSync(manifestPath, manifest);

for (const path of [
  join(root, "package.json"),
  join(root, "apps/api/package.json"),
  join(root, "apps/web/package.json"),
  join(root, "packages/shared/package.json"),
  join(root, "packages/storage/package.json"),
  join(root, "packages/ha-client/package.json"),
  join(root, "packages/domain/package.json"),
  join(root, "packages/ai-gateway/package.json")
]) {
  if (!existsSync(path)) {
    continue;
  }
  const value = JSON.parse(readFileSync(path, "utf8"));
  value.version = next;
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

execFileSync(process.execPath, [join(root, "scripts/check-package.mjs")], { stdio: "inherit", cwd: root });
execFileSync("npm", ["run", "build"], { stdio: "inherit", cwd: root, shell: process.platform === "win32" });

const fnpack = process.env.FNPACK_PATH ?? "fnpack";
try {
  execFileSync(fnpack, ["build", "--directory", "infra/fnos"], { stdio: "inherit", cwd: root, shell: process.platform === "win32" });
} catch (error) {
  throw new Error(`fnpack 构建失败。请先安装 fnpack 或设置 FNPACK_PATH。原始错误：${error instanceof Error ? error.message : String(error)}`);
}

const candidates = [
  join(root, "infra/fnos", `homepivot_${next}.fpk`),
  join(root, "infra/fnos", "homepivot.fpk"),
  join(root, `homepivot_${next}.fpk`),
  join(root, "homepivot.fpk")
];
const source = candidates.find((path) => existsSync(path));
if (!source) {
  throw new Error("fnpack 未产出可识别的 .fpk 文件");
}
const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const target = join(releasesDir, `homepivot_${next}_all_${date}.fpk`);
renameSync(source, target);

const logPath = join(releasesDir, "build-log.json");
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, "utf8")) : [];
log.push({
  version: next,
  file: target.replace(root, "").replace(/\\/g, "/"),
  builtAt: new Date().toISOString(),
  commit: process.env.GIT_COMMIT ?? null
});
writeFileSync(logPath, `${JSON.stringify(log, null, 2)}\n`);
console.log(`构建完成：${target}`);
