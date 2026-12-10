import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { TextDecoder } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const manifestPath = join(root, "infra/fnos/manifest");
const releasesDir = join(root, "releases");
const rebuild = process.argv.includes("--rebuild");
const utf8 = new TextDecoder("utf-8", { fatal: true });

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

function listFiles(relativeDir) {
  const dir = join(root, relativeDir);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .map((name) => `${relativeDir}/${name}`);
}

function hasUtf8Bom(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function runNpm(script) {
  execFileSync("npm", ["run", script], { stdio: "inherit", cwd: root, shell: process.platform === "win32" });
}

function gitResult(args) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" });
}

function tagExists(version) {
  const result = gitResult(["rev-parse", "-q", "--verify", `refs/tags/v${version}`]);
  if (result.status === 0) {
    return true;
  }
  if (result.status === 1) {
    return false;
  }
  throw new Error(`无法检查 git tag v${version}：${result.stderr || result.error}`);
}

function headCommit() {
  const result = gitResult(["rev-parse", "HEAD"]);
  if (result.status === 0 && result.stdout.trim()) {
    return result.stdout.trim();
  }
  return process.env.GIT_COMMIT ?? null;
}

function findReleasePackage(version) {
  if (!existsSync(releasesDir)) {
    return null;
  }
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^homepivot_${escaped}(?:_all(?:_\\d{8})?)?\\.fpk$`);
  return readdirSync(releasesDir).find((name) => pattern.test(name)) ?? null;
}

function assertVersionUnused(version) {
  const existing = findReleasePackage(version);
  if (existing) {
    throw new Error(`版本 ${version} 已存在构建产物（releases/${existing}），拒绝复用版本号`);
  }
  const logPath = join(releasesDir, "build-log.json");
  if (existsSync(logPath)) {
    let log;
    try {
      log = JSON.parse(readFileSync(logPath, "utf8"));
    } catch (error) {
      throw new Error(`build-log.json 解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (Array.isArray(log) && log.some((entry) => entry && entry.version === version)) {
      throw new Error(`版本 ${version} 已出现在 build-log.json，拒绝复用版本号`);
    }
  }
}

/**
 * Linux 侧文本文件必须是 UTF-8 无 BOM + LF。
 * Windows 工作区可能因编辑器或 Git 配置带入 CRLF/BOM，这里在打包前做字节级清洗，
 * 并立即回读校验，确保 fnpack 拿到的是干净输入。
 */
function cleanLinuxTextFiles() {
  let cleanedCount = 0;
  for (const relativePath of linuxTextFiles) {
    const path = join(root, relativePath);
    if (!existsSync(path)) {
      continue;
    }
    const original = readFileSync(path);
    let bytes = original;
    if (hasUtf8Bom(bytes)) {
      bytes = bytes.subarray(3);
    }
    let text;
    try {
      text = utf8.decode(bytes);
    } catch {
      throw new Error(`Linux 文本文件不是有效 UTF-8：${relativePath}`);
    }
    text = text.replace(/\r\n?/g, "\n");
    const cleaned = Buffer.from(text, "utf8");
    if (!cleaned.equals(original)) {
      writeFileSync(path, cleaned);
      cleanedCount += 1;
      console.log(`已清洗文本字节：${relativePath}`);
    }

    const verified = readFileSync(path);
    if (hasUtf8Bom(verified)) {
      throw new Error(`回读校验失败：${relativePath} 仍带 UTF-8 BOM`);
    }
    if (verified.includes(0x0d)) {
      throw new Error(`回读校验失败：${relativePath} 仍包含 CRLF/CR`);
    }
    try {
      utf8.decode(verified);
    } catch {
      throw new Error(`回读校验失败：${relativePath} 不是有效 UTF-8`);
    }
  }
  if (cleanedCount === 0) {
    console.log("Linux 文本文件字节校验通过（UTF-8 无 BOM + LF）");
  }
}

function syncRuntimePayload(version) {
  const appDir = join(root, "infra/fnos/app");
  for (const name of ["server", "packages", "web"]) {
    rmSync(join(appDir, name), { recursive: true, force: true });
  }
  mkdirSync(appDir, { recursive: true });
  cpSync(join(root, "apps/api/src"), join(appDir, "server"), { recursive: true });
  cpSync(join(root, "packages"), join(appDir, "packages"), { recursive: true });
  cpSync(join(root, "apps/web/dist"), join(appDir, "web"), { recursive: true });
  // 测试文件不进包：既减小体积，也避免与主仓测试重复。
  for (const name of readdirSync(join(appDir, "packages"))) {
    rmSync(join(appDir, "packages", name, "test"), { recursive: true, force: true });
  }

  const runtimePackage = {
    name: "homepivot-runtime",
    version,
    private: true,
    type: "module",
    scripts: { start: "node --import tsx server/server.ts" },
    dependencies: {
      "@fastify/cookie": "^11.0.1",
      "@fastify/static": "^8.1.0",
      "@fastify/websocket": "^11.0.1",
      fastify: "^5.2.1",
      tsx: "^4.19.2"
    }
  };
  writeFileSync(join(appDir, "package.json"), `${JSON.stringify(runtimePackage, null, 2)}\n`);

  const runtimeTsconfig = {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ["node"],
      baseUrl: ".",
      paths: {
        "@homepivot/shared": ["packages/shared/src/index.ts"],
        "@homepivot/storage": ["packages/storage/src/index.ts"],
        "@homepivot/ha-client": ["packages/ha-client/src/index.ts"],
        "@homepivot/domain": ["packages/domain/src/index.ts"],
        "@homepivot/ai-gateway": ["packages/ai-gateway/src/index.ts"]
      }
    },
    include: ["server/**/*.ts", "packages/**/*.ts"]
  };
  writeFileSync(join(appDir, "tsconfig.json"), `${JSON.stringify(runtimeTsconfig, null, 2)}\n`);
}

/**
 * 同步 compose 里的镜像标签版本，避免 FPK 内置 compose 指向不存在的镜像版本。
 * 只改 `${VAR:-旧版本}` 的默认值部分，环境变量名保持不变。
 */
function syncImageVersion(version) {
  const targets = [
    join(root, "infra/fnos/app/docker/docker-compose.yaml"),
    join(root, "infra/docker/docker-compose.yaml")
  ];
  for (const file of targets) {
    if (!existsSync(file)) {
      continue;
    }
    const content = readFileSync(file, "utf8");
    const updated = content.replace(
      /(image:\s*kwink\/homepivot:\$\{[A-Z_]+:-)([^}]+)(\})/,
      `$1${version}$3`
    );
    if (updated !== content) {
      writeFileSync(file, updated);
      console.log(`已同步镜像标签版本：${file.replace(root, "").replace(/\\/g, "/")} -> ${version}`);
    }
  }
}

function readTarString(buffer, offset, length) {
  const slice = buffer.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8");
}

function parseTar(buffer) {
  const entries = [];
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const modeText = readTarString(header, 100, 8).trim();
    const sizeText = readTarString(header, 124, 12).trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    const type = String.fromCharCode(header[156] || 48);
    const dataStart = offset + 512;
    entries.push({
      name: fullName,
      mode: modeText ? Number.parseInt(modeText, 8) : 0,
      type,
      data: buffer.subarray(dataStart, dataStart + size)
    });
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function writeTarOctal(header, offset, length, value) {
  const text = value.toString(8).padStart(length - 1, "0");
  header.write(text, offset, length - 1, "ascii");
  header[offset + length - 1] = 0;
}

function updateTarChecksum(header) {
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of header) {
    sum += byte;
  }
  header.write(sum.toString(8).padStart(6, "0"), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
}

/**
 * fnpack 在 Windows 上产出的 tar 头不带可执行位。
 * 解压外层 tar，直接改写 cmd/* 的 mode 为 0755、目录为 0755、其余文件为 0644，
 * 重新计算 tar 校验和后写回 gzip。
 */
function normalizeFpkModes(fpkPath) {
  const tar = gunzipSync(readFileSync(fpkPath));
  const output = Buffer.from(tar);
  let offset = 0;
  let changed = 0;
  while (offset + 512 <= output.length) {
    const header = output.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeText = readTarString(header, 124, 12).trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    const type = String.fromCharCode(header[156] || 48);

    let mode = null;
    if (type === "5") {
      mode = 0o755;
    } else if (fullName.startsWith("cmd/")) {
      mode = 0o755;
    } else if (type === "0" || type === "\0") {
      mode = 0o644;
    }
    if (mode !== null) {
      writeTarOctal(header, 100, 8, mode);
      updateTarChecksum(header);
      changed += 1;
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  writeFileSync(fpkPath, gzipSync(output));
  console.log(`已补齐 FPK 执行位与常规权限：${changed} 个条目`);
}

function verifyFpk(fpkPath, version) {
  const entries = parseTar(gunzipSync(readFileSync(fpkPath)));
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  if (!byName.has("app.tgz")) {
    throw new Error("FPK 缺少 app.tgz 运行负载");
  }
  for (const name of cmdScripts) {
    const entry = byName.get(`cmd/${name}`);
    if (!entry) {
      throw new Error(`FPK 缺少 cmd/${name}`);
    }
    if ((entry.mode & 0o777) !== 0o755) {
      throw new Error(`FPK 执行位错误：cmd/${name} mode=${(entry.mode & 0o777).toString(8)}`);
    }
    if (hasUtf8Bom(entry.data) || entry.data.includes(0x0d)) {
      throw new Error(`FPK 内 cmd/${name} 不是 UTF-8 无 BOM + LF`);
    }
  }
  const manifestEntry = byName.get("manifest");
  if (!manifestEntry) {
    throw new Error("FPK 缺少 manifest");
  }
  // fnpack 会把 manifest 重新排版为「键 + 对齐空格 + = 值」并使用 CRLF，
  // 因此这里只回读版本值；源码 manifest 的字节清洗已在打包前校验。
  const packagedVersion = manifestEntry.data.toString("utf8").match(/^\s*version\s*=\s*(.+)$/m)?.[1]?.trim();
  if (packagedVersion !== version) {
    throw new Error(`FPK 内 manifest 版本不是 ${version}，实际 ${packagedVersion ?? "缺失"}`);
  }
  console.log("FPK 回读校验通过：九脚本 0755、cmd 为 UTF-8 无 BOM + LF、manifest 版本正确");
}

let manifest = readFileSync(manifestPath, "utf8");
const current = manifest.match(/^version=(.+)$/m)?.[1]?.trim() ?? "0.0.0";
if (!/^\d+\.\d+\.\d+$/.test(current)) {
  throw new Error(`manifest 版本号格式无效：${current}`);
}
const parts = current.split(".").map(Number);
const next = rebuild ? current : [parts[0], parts[1], (parts[2] ?? 0) + 1].join(".");

if (!rebuild) {
  assertVersionUnused(next);
}
if (tagExists(next)) {
  throw new Error(`版本 ${next} 已存在 git tag v${next}，拒绝重复构建`);
}

// 构建前先跑测试与实时通道冒烟；失败时尚未修改版本号，工作区保持干净。
runNpm("test");
runNpm("smoke:ws");

if (!rebuild) {
  console.log(`版本递增：${current} -> ${next}`);
} else {
  // 重打当前版本：不递增版本号，仅重新产出安装包（用于修复构建内容但版本不变）。
  console.log(`重打版本：${current}`);
}

manifest = manifest.replace(/^version=.*$/m, `version=${next}`);
writeFileSync(manifestPath, manifest);
syncImageVersion(next);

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

cleanLinuxTextFiles();
execFileSync(process.execPath, [join(root, "scripts/check-package.mjs")], { stdio: "inherit", cwd: root });
execFileSync("npm", ["run", "build"], { stdio: "inherit", cwd: root, shell: process.platform === "win32" });
syncRuntimePayload(next);

const fnpack = process.env.FNPACK_PATH ?? "fnpack";
const fnpackArgs = process.env.FNPACK_SIGN === "true"
  ? ["build", "--directory", "infra/fnos"]
  : ["build", "--directory", "infra/fnos", "--nosign"];
try {
  execFileSync(fnpack, fnpackArgs, { stdio: "inherit", cwd: root, shell: process.platform === "win32" });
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
normalizeFpkModes(source);
verifyFpk(source, next);

mkdirSync(releasesDir, { recursive: true });
const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const target = join(releasesDir, `homepivot_${next}_all_${date}.fpk`);
renameSync(source, target);

const logPath = join(releasesDir, "build-log.json");
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, "utf8")) : [];
log.push({
  version: next,
  file: target.replace(root, "").replace(/\\/g, "/"),
  builtAt: new Date().toISOString(),
  commit: headCommit()
});
writeFileSync(logPath, `${JSON.stringify(log, null, 2)}\n`);
console.log(`构建完成：${target}`);
