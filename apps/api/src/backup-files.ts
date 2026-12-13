import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve, dirname, parse, sep } from "node:path";
import type { BackupFileInfo, BackupSettings, BackupSchedule } from "@homepivot/shared";

/**
 * 备份文件管理：命名、目录校验、写入、列表、清理与读取。
 *
 * 备份里包含本地账号密码摘要，文件按 0600 写入；目录允许自定义，但必须是
 * 绝对路径、不能包含 `..`、不能落在容器临时目录或系统目录，并且保存前要
 * 实际写探针验证可写。校验失败直接报错，由调用方保留原配置。
 */

const FILE_PATTERN = /^homepivot-backup-v(.+?)-(\d{8}T\d{9}Z)-(auto|manual)\.json$/;

const FORBIDDEN_PREFIXES = ["/tmp", "/var/tmp", "/dev/shm", "/run", "/proc", "/sys", "/dev"];

function invalid(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400, code: "INVALID_BACKUP_DIRECTORY" });
}

function resolveDefaultDirectory(dataDir: string): string {
  return join(dataDir, "backups");
}

function formatStamp(date: Date): string {
  const iso = date.toISOString();
  return iso.replace(/[-:]/g, "").replace(".", "");
}

function parseStamp(stamp: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z$/.exec(stamp);
  if (!match) {
    return new Date().toISOString();
  }
  return new Date(Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
    Number(match[7])
  )).toISOString();
}

export function defaultBackupDirectory(dataDir: string): string {
  return resolveDefaultDirectory(dataDir);
}

/** 目录合法性 + 可写探针；成功返回规范化后的绝对路径。 */
export function validateBackupDirectory(raw: string | null | undefined, dataDir: string): string {
  const value = (raw ?? "").trim();
  if (!value) {
    const fallback = resolveDefaultDirectory(dataDir);
    ensureWritableDirectory(fallback);
    return fallback;
  }
  if (value.includes("\0")) {
    throw invalid("备份目录包含非法字符");
  }
  if (!isAbsolute(value)) {
    throw invalid("备份目录必须是绝对路径");
  }
  const segments = value.split(/[\\/]+/);
  if (segments.includes("..")) {
    throw invalid("备份目录不能包含 .. 越界路径");
  }
  const resolved = resolve(value);
  if (resolved === parse(resolved).root) {
    throw invalid("不能使用磁盘根目录作为备份目录");
  }
  const normalizedRaw = value.replace(/\\/g, "/");
  for (const prefix of FORBIDDEN_PREFIXES) {
    if (
      normalizedRaw === prefix ||
      normalizedRaw.startsWith(`${prefix}/`) ||
      resolved === prefix ||
      resolved.startsWith(`${prefix}${sep}`)
    ) {
      throw invalid(`不能使用容器临时或系统目录作为备份目录：${prefix}`);
    }
  }
  ensureWritableDirectory(resolved);
  return resolved;
}

export function ensureWritableDirectory(directory: string): void {
  try {
    if (existsSync(directory) && !statSync(directory).isDirectory()) {
      throw new Error("目标路径不是目录");
    }
    mkdirSync(directory, { recursive: true });
    const probe = join(directory, `.homepivot-write-probe-${process.pid}-${Date.now()}`);
    writeFileSync(probe, "ok", "utf8");
    unlinkSync(probe);
  } catch (error) {
    throw invalid(`备份目录不可写：${error instanceof Error ? error.message : "未知错误"}`);
  }
}

export function normalizeBackupSettings(input: Record<string, unknown>, current: BackupSettings): BackupSettings {
  const schedule = (input.schedule ?? current.schedule) as BackupSchedule;
  if (!["off", "daily", "weekly", "interval"].includes(schedule)) {
    throw invalid("备份周期无效");
  }
  const rawInterval = Number(input.intervalHours ?? current.intervalHours);
  if (!Number.isInteger(rawInterval) || rawInterval < 1 || rawInterval > 168) {
    throw invalid("自定义间隔必须是 1–168 的整数小时");
  }
  const rawRetention = Number(input.retention ?? current.retention);
  if (!Number.isInteger(rawRetention) || rawRetention < 1 || rawRetention > 50) {
    throw invalid("保留份数必须是 1–50 的整数");
  }
  return { schedule, intervalHours: rawInterval, retention: rawRetention, directory: current.directory };
}

export function backupFileName(version: string, createdAt: Date, kind: "auto" | "manual"): string {
  return `homepivot-backup-v${version}-${formatStamp(createdAt)}-${kind}.json`;
}

export function parseBackupFileName(name: string): { version: string; createdAt: string; kind: "auto" | "manual" } | null {
  const match = FILE_PATTERN.exec(name);
  if (!match) {
    return null;
  }
  return {
    version: match[1],
    createdAt: parseStamp(match[2]),
    kind: match[3] as "auto" | "manual"
  };
}

export function writeBackupFile(directory: string, bundle: { appVersion: string; createdAt: string }, kind: "auto" | "manual"): BackupFileInfo {
  ensureWritableDirectory(directory);
  const createdAt = new Date(bundle.createdAt);
  let fileDate = Number.isFinite(createdAt.getTime()) ? createdAt : new Date();
  let name = backupFileName(bundle.appVersion, fileDate, kind);
  // 同一毫秒内连续备份时顺延时间戳，保证文件名唯一且仍可解析。
  while (existsSync(join(directory, name))) {
    fileDate = new Date(fileDate.getTime() + 1);
    name = backupFileName(bundle.appVersion, fileDate, kind);
  }
  const path = join(directory, name);
  writeFileSync(path, `${JSON.stringify(bundle, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  const stat = statSync(path);
  return {
    name,
    path,
    size: stat.size,
    version: bundle.appVersion,
    createdAt: fileDate.toISOString(),
    kind
  };
}

export function listBackupFiles(directory: string): BackupFileInfo[] {
  if (!existsSync(directory)) {
    return [];
  }
  const items: BackupFileInfo[] = [];
  for (const name of readdirSync(directory)) {
    const parsed = parseBackupFileName(name);
    if (!parsed) {
      continue;
    }
    const path = join(directory, name);
    try {
      const stat = statSync(path);
      if (!stat.isFile()) {
        continue;
      }
      items.push({ name, path, size: stat.size, ...parsed });
    } catch {
      // 文件可能刚被删除，忽略。
    }
  }
  return items.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

/** 超出保留份数的旧备份按创建时间清理，返回被删除的文件名。 */
export function pruneBackups(directory: string, retention: number): string[] {
  const items = listBackupFiles(directory);
  const removed: string[] = [];
  for (const item of items.slice(Math.max(0, retention))) {
    try {
      unlinkSync(item.path);
      removed.push(item.name);
    } catch {
      // 单个文件删除失败不阻塞备份流程。
    }
  }
  return removed;
}

function safePath(directory: string, name: string): string {
  if (!parseBackupFileName(name)) {
    throw Object.assign(new Error("备份文件名不合法"), { statusCode: 400, code: "INVALID_BACKUP_FILE" });
  }
  const path = resolve(directory, name);
  if (dirname(path) !== resolve(directory)) {
    throw Object.assign(new Error("备份路径越界"), { statusCode: 400, code: "INVALID_BACKUP_FILE" });
  }
  return path;
}

export function readBackupFile(directory: string, name: string): unknown {
  const path = safePath(directory, name);
  if (!existsSync(path)) {
    throw Object.assign(new Error("备份文件不存在"), { statusCode: 404, code: "NOT_FOUND" });
  }
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

export function deleteBackupFile(directory: string, name: string): void {
  const path = safePath(directory, name);
  if (!existsSync(path)) {
    throw Object.assign(new Error("备份文件不存在"), { statusCode: 404, code: "NOT_FOUND" });
  }
  unlinkSync(path);
}

export function computeNextRunAt(settings: BackupSettings, lastRunAt: string | null): string | null {
  if (settings.schedule === "off" || !lastRunAt) {
    return null;
  }
  const last = Date.parse(lastRunAt);
  if (!Number.isFinite(last)) {
    return null;
  }
  const hours = settings.schedule === "daily" ? 24 : settings.schedule === "weekly" ? 24 * 7 : settings.intervalHours;
  return new Date(last + hours * 3600 * 1000).toISOString();
}
