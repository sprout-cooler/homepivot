import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

/**
 * 结构化运行日志。
 *
 * 每行一个 JSON 对象（ts / level / scope / message / meta），写入数据目录下的
 * `logs/homepivot.log`，超过阈值后滚动为 `.1`、`.2`，最多保留 maxFiles 份。
 * 令牌、密码、API Key 等敏感字段在落盘前统一脱敏，诊断导出也复用同一套规则。
 */

const SENSITIVE_KEY = /^(token|accesstoken|refreshtoken|apikey|password|passwordhash|authorization|cookie|secret|privatekey)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key.replace(/[_-]/g, "").toLowerCase());
}

/** 文本级脱敏：Authorization 头、Bearer 令牌与 `token: "..."` 这类内联键值。 */
export function redactText(text: string): string {
  return text
    .replace(/(authorization\s*[:=]\s*)(?:bearer\s+)?\S+/gi, "$1***")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(
      /("?(?:access_?token|token|api_?key|password|cookie|secret)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)/gi,
      "$1\"***\""
    );
}

/** 深度脱敏：对象里命中敏感键名的值一律替换为 `***`。 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 8) {
    return "[depth-limit]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = isSensitiveKey(key) ? "***" : redactValue(item, depth + 1);
    }
    return result;
  }
  if (typeof value === "string") {
    return redactText(value);
  }
  return value;
}

export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  ts: string;
  level: LogLevel;
  scope: string;
  message: string;
  meta?: Record<string, unknown>;
}

export interface LoggerOptions {
  dir: string;
  fileName?: string;
  maxBytes?: number;
  maxFiles?: number;
  now?: () => Date;
}

export class StructuredLogger {
  private readonly dir: string;
  private readonly file: string;
  private readonly maxBytes: number;
  private readonly maxFiles: number;
  private readonly now: () => Date;
  private readonly errors: LogEntry[] = [];

  constructor(options: LoggerOptions) {
    this.dir = options.dir;
    this.file = join(options.dir, options.fileName ?? "homepivot.log");
    this.maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
    this.maxFiles = Math.max(1, options.maxFiles ?? 3);
    this.now = options.now ?? (() => new Date());
    mkdirSync(this.dir, { recursive: true });
  }

  info(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.write("info", scope, message, meta);
  }

  warn(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.write("warn", scope, message, meta);
  }

  error(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.write("error", scope, message, meta);
  }

  /** 最近错误（内存保留，供诊断导出；重启后从日志文件里看历史）。 */
  recentErrors(limit = 20): LogEntry[] {
    return this.errors.slice(-limit).reverse();
  }

  snapshot(): { file: string; size: number; files: string[] } {
    const files: string[] = [];
    for (let index = 0; index < this.maxFiles; index += 1) {
      const path = index === 0 ? this.file : `${this.file}.${index}`;
      if (existsSync(path)) {
        files.push(path);
      }
    }
    return {
      file: this.file,
      size: existsSync(this.file) ? statSync(this.file).size : 0,
      files
    };
  }

  private write(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>): void {
    const entry: LogEntry = {
      ts: this.now().toISOString(),
      level,
      scope,
      message: redactText(String(message)),
      ...(meta ? { meta: redactValue(meta) as Record<string, unknown> } : {})
    };
    if (level === "error") {
      this.errors.push(entry);
      if (this.errors.length > 100) {
        this.errors.shift();
      }
    }
    const line = `${JSON.stringify(entry)}\n`;
    try {
      this.rotateIfNeeded(Buffer.byteLength(line));
      appendFileSync(this.file, line, "utf8");
    } catch {
      // 日志写盘失败不能影响业务；保留内存错误摘要即可。
    }
  }

  private rotateIfNeeded(nextBytes: number): void {
    const currentSize = existsSync(this.file) ? statSync(this.file).size : 0;
    if (currentSize === 0 || currentSize + nextBytes <= this.maxBytes) {
      return;
    }
    // 旧的 `.maxFiles-1` 直接丢弃，其余依次后移。
    for (let index = this.maxFiles - 1; index >= 1; index -= 1) {
      const from = index === 1 ? this.file : `${this.file}.${index - 1}`;
      const to = `${this.file}.${index}`;
      if (existsSync(to)) {
        unlinkSync(to);
      }
      if (existsSync(from)) {
        renameSync(from, to);
      }
    }
  }
}
