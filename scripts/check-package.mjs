import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { TextDecoder } from "node:util";

const root = resolve(import.meta.dirname, "..");
const errors = [];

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

for (const item of required) {
  if (!existsSync(join(root, item))) {
    errors.push(`缺少必要路径：${item}`);
  }
}

function listFiles(relativeDir) {
  const dir = join(root, relativeDir);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .map((name) => `${relativeDir}/${name}`);
}

const cmdScripts = [
  "config_callback",
  "config_init",
  "install_callback",
  "install_init",
  "main",
  "uninstall_callback",
  "uninstall_init",
  "upgrade_callback",
  "upgrade_init"
];

const linuxTextFiles = [
  "infra/fnos/manifest",
  "infra/fnos/app/ui/config",
  "infra/fnos/app/docker/Dockerfile",
  "infra/fnos/app/docker/docker-compose.yaml",
  "infra/fnos/app/docker/.dockerignore",
  "infra/docker/Dockerfile",
  "infra/docker/docker-compose.yaml",
  "infra/docker/.dockerignore",
  ...cmdScripts.map((name) => `infra/fnos/cmd/${name}`),
  ...listFiles("infra/fnos/config"),
  ...listFiles("infra/fnos/wizard")
];

const utf8 = new TextDecoder("utf-8", { fatal: true });

function hasUtf8Bom(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function parseManifest(content) {
  const entries = new Map();
  for (const line of content.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) {
      continue;
    }
    const index = line.indexOf("=");
    if (index <= 0) {
      continue;
    }
    entries.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  return entries;
}

const manifestPath = join(root, "infra/fnos/manifest");
const manifestContent = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : "";
const manifest = parseManifest(manifestContent);
const version = manifest.get("version");

const requiredManifestKeys = [
  "appname",
  "version",
  "display_name",
  "desc",
  "maintainer",
  "maintainer_url",
  "distributor",
  "distributor_url",
  "source",
  "platform",
  "desktop_uidir",
  "desktop_applaunchname",
  "os_min_version",
  "changelog"
];
for (const key of requiredManifestKeys) {
  if (!manifest.get(key)) {
    errors.push(`manifest 缺少必填字段：${key}`);
  }
}
for (const key of ["maintainer_url", "distributor_url"]) {
  const value = manifest.get(key);
  if (value && !isHttpUrl(value)) {
    errors.push(`manifest ${key} 不是有效的 http(s) 地址：${value}`);
  }
}

const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (!version) {
  errors.push("manifest 缺少 version");
} else if (version !== packageJson.version) {
  errors.push(`版本不一致：manifest=${version}，package.json=${packageJson.version}`);
}
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
  errors.push(`版本号格式无效：${version}`);
}

const readmePath = join(root, "README.md");
if (!existsSync(readmePath)) {
  errors.push("缺少 README.md");
} else {
  const readme = readFileSync(readmePath, "utf8");
  const heading = "## 关于与仓库地址";
  const start = readme.indexOf(heading);
  if (start === -1) {
    errors.push("README 缺少「关于与仓库地址」章节");
  } else {
    const afterHeading = readme.slice(start + heading.length);
    const nextHeading = afterHeading.search(/\n## /);
    const section = nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading);
    const links = [...section.matchAll(/https?:\/\/[^\s<>()|]+/g)].map((match) => match[0].replace(/[.,;]+$/, ""));
    if (links.length < 3) {
      errors.push("README「关于与仓库地址」至少需要 3 个有效链接");
    }
    for (const key of ["maintainer_url", "distributor_url"]) {
      const value = manifest.get(key);
      if (value && !links.includes(value)) {
        errors.push(`README「关于与仓库地址」缺少 manifest 链接：${key}=${value}`);
      }
    }
  }
}

for (const name of cmdScripts) {
  const relativePath = `infra/fnos/cmd/${name}`;
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    errors.push(`缺少生命周期脚本：${relativePath}`);
    continue;
  }
  if (!statSync(path).isFile()) {
    errors.push(`生命周期脚本不是普通文件：${relativePath}`);
    continue;
  }
  const content = readFileSync(path, "utf8");
  if (!content.startsWith("#!/bin/bash")) {
    errors.push(`生命周期脚本缺少 #!/bin/bash：${relativePath}`);
  }
}

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const icons = [
  ["infra/fnos/ICON.PNG", 64],
  ["infra/fnos/ICON_256.PNG", 256],
  ["infra/fnos/app/ui/images/icon_16.png", 16],
  ["infra/fnos/app/ui/images/icon_32.png", 32],
  ["infra/fnos/app/ui/images/icon_48.png", 48],
  ["infra/fnos/app/ui/images/icon_64.png", 64],
  ["infra/fnos/app/ui/images/icon_128.png", 128],
  ["infra/fnos/app/ui/images/icon_256.png", 256]
];

for (const [relativePath, expectedSize] of icons) {
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    errors.push(`缺少图标：${relativePath}`);
    continue;
  }
  const bytes = readFileSync(path);
  if (bytes.length < 512) {
    errors.push(`图标疑似占位（文件过小）：${relativePath}（${bytes.length} 字节）`);
  }
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(pngSignature)) {
    errors.push(`图标不是有效 PNG：${relativePath}`);
    continue;
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== expectedSize || height !== expectedSize) {
    errors.push(`图标尺寸不符：${relativePath} 期望 ${expectedSize}x${expectedSize}，实际 ${width}x${height}`);
  }
}

for (const relativePath of linuxTextFiles) {
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    continue;
  }
  const bytes = readFileSync(path);
  if (hasUtf8Bom(bytes)) {
    errors.push(`Linux 文本文件带 UTF-8 BOM：${relativePath}`);
  }
  if (bytes.includes(0x0d)) {
    errors.push(`Linux 文本文件包含 CRLF/CR：${relativePath}`);
  }
  try {
    utf8.decode(bytes);
  } catch {
    errors.push(`Linux 文本文件不是有效 UTF-8：${relativePath}`);
  }
}

// 网络隔离门禁：复用系统/内置网络，不得自建 networks、声明网段或使用 host。
const composeNetworks = new Map([
  ["infra/fnos/app/docker/docker-compose.yaml", "trim-default"],
  ["infra/docker/docker-compose.yaml", "bridge"]
]);
for (const [relativePath, expectedNetwork] of composeNetworks) {
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    continue;
  }
  const content = readFileSync(path, "utf8");
  if (/^\s*network_mode\s*:\s*["']?host["']?\s*$/m.test(content)) {
    errors.push(`compose 不得使用 host 网络：${relativePath}`);
  }
  if (/^\s*(driver|driver_opts|ipam|subnet)\s*:/m.test(content)) {
    errors.push(`compose 不得声明自定义网络驱动或网段：${relativePath}`);
  }
  if (/^\s*networks\s*:/m.test(content)) {
    errors.push(`compose 不得声明 networks 块（应复用系统/内置网络）：${relativePath}`);
  }
  if (!content.includes(`network_mode: \${HOMEPIVOT_DOCKER_NETWORK:-${expectedNetwork}}`)) {
    errors.push(`compose 应通过 network_mode 默认复用 ${expectedNetwork}：${relativePath}`);
  }
  if (!/^\s*ports\s*:/m.test(content)) {
    errors.push(`compose 缺少 ports 端口映射：${relativePath}`);
  }
}

function walk(dir, found) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".tmp" || name === ".tools" || name === ".workbuddy") {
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
