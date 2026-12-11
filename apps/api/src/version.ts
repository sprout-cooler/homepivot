import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * 应用版本号的唯一来源。
 *
 * 为什么不再各处写死字面量：备份文件里的 appVersion、`/api/v1/health` 的 version、
 * 检查更新的 current 三者必须是同一个值。历史上 backup.ts 的兜底写死过 "0.2.4"，
 * 打包后读不到 package.json 时会导出「0.5.x 的备份却是 0.2.4 写的」，排障时互相打架。
 *
 * 目录布局因部署形态而异，逐个候选尝试：
 * · 本地开发：apps/api/src/version.ts → apps/api/package.json、仓库根 package.json
 * · FPK 镜像：/app/server/version.ts → /app/package.json（构建时按版本号生成）
 * · 独立镜像：/app/apps/api/src/version.ts → /app/apps/api/package.json、/app/package.json
 */
function readPackageVersion(): string {
  for (const relative of ["../package.json", "../../../package.json"]) {
    try {
      const value = JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8")) as { version?: unknown };
      if (typeof value.version === "string" && value.version) {
        return value.version;
      }
    } catch {
      // 打包后的目录布局可能不同，继续尝试下一个候选。
    }
  }
  return "";
}

/** 当前运行版本；环境变量优先（便于排障时临时覆盖），最后兜底到当前真实版本号。 */
export const APP_VERSION = process.env.HOMEPIVOT_VERSION ?? (readPackageVersion() || "0.5.4");
