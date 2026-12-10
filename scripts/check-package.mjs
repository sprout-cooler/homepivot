import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const required = [
  "infra/fnos/manifest",
  "infra/fnos/config/privilege",
  "infra/fnos/config/resource",
  "infra/fnos/ICON.PNG",
  "infra/fnos/ICON_256.PNG",
  "infra/fnos/app",
  "infra/fnos/cmd",
  "infra/fnos/wizard",
  "infra/fnos/app/docker/docker-compose.yaml",
  "infra/fnos/app/ui/config"
];

const errors = [];
for (const item of required) {
  if (!existsSync(join(root, item))) {
    errors.push(`缺少必要路径：${item}`);
  }
}

const manifest = readFileSync(join(root, "infra/fnos/manifest"), "utf8");
const version = manifest.match(/^version=(.+)$/m)?.[1]?.trim();
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (!version) {
  errors.push("manifest 缺少 version");
} else if (version !== packageJson.version) {
  errors.push(`版本不一致：manifest=${version}，package.json=${packageJson.version}`);
}
if (!/^\d+\.\d+\.\d+/.test(version ?? "")) {
  errors.push(`版本号格式无效：${version}`);
}

function walk(dir, found) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git") {
      continue;
    }
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path, found);
    } else if (name.endsWith(".fpk")) {
      found.push(path);
    }
  }
}

const packages = [];
walk(root, packages);
for (const file of packages) {
  const rel = relative(root, file).replace(/\\/g, "/");
  if (!rel.startsWith("releases/")) {
    errors.push(`最终包散落在 releases/ 之外：${rel}`);
  }
}

if (errors.length > 0) {
  console.error("打包门禁失败：");
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}
console.log(`打包门禁通过：版本 ${version}`);
