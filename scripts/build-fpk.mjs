import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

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

const manifestPath = join(root, "infra/fnos/manifest");
const releasesDir = join(root, "releases");
const rebuild = process.argv.includes("--rebuild");
let manifest = readFileSync(manifestPath, "utf8");
const current = manifest.match(/^version=(.+)$/m)?.[1]?.trim() ?? "0.0.0";
const parts = current.split(".").map(Number);
if (rebuild) {
  // 重打当前版本：不递增版本号，仅重新产出安装包（用于修复构建内容但版本不变）。
  console.log(`重打版本：${current}`);
} else {
  parts[2] = (parts[2] ?? 0) + 1;
}
const next = rebuild ? current : parts.join(".");

if (!rebuild && existsSync(join(releasesDir, `homepivot_${next}_all.fpk`))) {
  throw new Error(`版本 ${next} 已存在构建产物，拒绝复用版本号`);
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
