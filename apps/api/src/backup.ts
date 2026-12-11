import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateLayout } from "@homepivot/domain";
import type { BackupBundle, BackupUser, FloorLayout, HaSettings, RuleDefinition } from "@homepivot/shared";
import type { AppContext } from "./context.js";
import {
  LAYOUT_IMAGE_TYPES,
  readLayoutImageBytes,
  readLayoutImageMeta,
  removeLayoutImage,
  replaceLayoutImage,
  validateLayoutImagePayload
} from "./layout-image.js";

const BACKUP_FORMAT = "homepivot-backup";
const BACKUP_FEATURES = ["polygon-rooms", "openings"] as const;

function badRequest(code: string, message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400, code });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readAppVersion(): string {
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
  return process.env.HOMEPIVOT_VERSION ?? "0.2.4";
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") {
    return fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function buildBackup(context: AppContext): BackupBundle {
  const users = (context.store.db.prepare(`
    SELECT id, username, password_hash, role, disabled, created_at
    FROM users WHERE id NOT LIKE 'gateway:%' ORDER BY created_at, username
  `).all() as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    role: String(row.role) === "admin" ? "admin" : "member",
    disabled: Number(row.disabled) === 1,
    createdAt: String(row.created_at)
  } satisfies BackupUser));

  const layouts = (context.store.db.prepare("SELECT data FROM layouts ORDER BY id").all() as Array<{ data: string }>)
    .map((row) => parseJson<FloorLayout>(row.data, null as unknown as FloorLayout))
    .filter((layout): layout is FloorLayout => Boolean(layout && layout.id));

  const rules = (context.store.db.prepare("SELECT * FROM rules ORDER BY created_at").all() as Array<Record<string, unknown>>)
    .map((row) => ({
      id: String(row.id),
      name: String(row.name),
      condition: parseJson(row.condition, { entityId: "", operator: "eq", value: "" }),
      action: parseJson(row.action, { entityId: "", service: "", params: {} }),
      mode: String(row.mode) === "auto" ? "auto" : "suggest",
      enabled: Number(row.enabled) === 1,
      grantedBy: row.granted_by ? String(row.granted_by) : null,
      createdAt: String(row.created_at)
    } satisfies RuleDefinition));

  const meta = readLayoutImageMeta(context);
  const bytes = meta ? readLayoutImageBytes(context, meta) : null;
  const layoutImage = meta && bytes
    ? { contentType: meta.contentType, data: bytes.toString("base64") }
    : null;

  return {
    format: BACKUP_FORMAT,
    schemaVersion: context.store.schemaVersion,
    features: [...BACKUP_FEATURES],
    appVersion: readAppVersion(),
    createdAt: new Date().toISOString(),
    data: {
      settings: context.settings(),
      users,
      layouts,
      rules,
      layoutImage
    }
  };
}

interface ParsedBackup {
  settings: HaSettings;
  users: BackupUser[];
  layouts: FloorLayout[];
  rules: RuleDefinition[];
  image: { buffer: Buffer; contentType: string; ext: string } | null;
}

function parseSettings(value: unknown): HaSettings {
  if (!isRecord(value)) {
    throw badRequest("INVALID_BACKUP", "备份缺少连接设置");
  }
  if (typeof value.url !== "string" || typeof value.token !== "string") {
    throw badRequest("INVALID_BACKUP", "备份中的连接设置格式无效");
  }
  if (value.mode !== "live" && value.mode !== "mock") {
    throw badRequest("INVALID_BACKUP", "备份中的运行模式无效");
  }
  const allowedTargets = Array.isArray(value.allowedTargets)
    ? value.allowedTargets.filter((item): item is string => typeof item === "string")
    : [];
  return { url: value.url, token: value.token, mode: value.mode, allowedTargets };
}

function parseUsers(value: unknown): BackupUser[] {
  if (!Array.isArray(value)) {
    throw badRequest("INVALID_BACKUP", "备份中的账号列表格式无效");
  }
  const users: BackupUser[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) {
      throw badRequest("INVALID_BACKUP", "备份中的账号条目格式无效");
    }
    const id = String(item.id ?? "").trim();
    const username = String(item.username ?? "").trim();
    const passwordHash = String(item.passwordHash ?? "");
    // 网关账号由 fnOS 身份头维护，恢复时跳过，避免把临时账号写进本地库。
    if (id.startsWith("gateway:") || passwordHash === "gateway") {
      continue;
    }
    if (!id || !username || !passwordHash.includes(":")) {
      throw badRequest("INVALID_BACKUP", "备份中的账号缺少必要字段");
    }
    if (ids.has(id) || names.has(username)) {
      throw badRequest("INVALID_BACKUP", "备份中存在重复账号");
    }
    if (item.role !== "admin" && item.role !== "member") {
      throw badRequest("INVALID_BACKUP", "备份中的账号角色无效");
    }
    ids.add(id);
    names.add(username);
    users.push({
      id,
      username,
      passwordHash,
      role: item.role,
      disabled: item.disabled === true,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString()
    });
  }
  return users;
}

function parseLayouts(value: unknown): FloorLayout[] {
  if (!Array.isArray(value)) {
    throw badRequest("INVALID_BACKUP", "备份中的户型列表格式无效");
  }
  return value.map((item) => {
    try {
      // 导入时 image 引用一律作废，稍后按实际写入的底图重新绑定。
      const layout = validateLayout({ ...(item as Record<string, unknown>), image: null });
      return { ...layout, image: null };
    } catch (error) {
      throw badRequest("INVALID_BACKUP", `备份中的户型无效：${error instanceof Error ? error.message : "未知错误"}`);
    }
  });
}

function parseRules(value: unknown): RuleDefinition[] {
  if (!Array.isArray(value)) {
    throw badRequest("INVALID_BACKUP", "备份中的规则列表格式无效");
  }
  return value.map((item) => {
    if (!isRecord(item) || !isRecord(item.condition) || !isRecord(item.action)) {
      throw badRequest("INVALID_BACKUP", "备份中的规则条目格式无效");
    }
    const condition = item.condition;
    const action = item.action;
    if (
      typeof condition.entityId !== "string" || !condition.entityId ||
      typeof action.entityId !== "string" || !action.entityId ||
      typeof action.service !== "string" || !action.service
    ) {
      throw badRequest("INVALID_BACKUP", "备份中的规则缺少条件或动作");
    }
    return {
      id: String(item.id ?? ""),
      name: String(item.name ?? "未命名规则"),
      condition: {
        entityId: condition.entityId,
        operator: condition.operator === "neq" || condition.operator === "gt" || condition.operator === "lt"
          ? condition.operator
          : "eq",
        value: typeof condition.value === "number" ? condition.value : String(condition.value ?? "")
      },
      action: {
        entityId: action.entityId,
        service: action.service,
        params: isRecord(action.params) ? action.params : {}
      },
      mode: item.mode === "auto" ? "auto" : "suggest",
      enabled: item.enabled !== false,
      grantedBy: typeof item.grantedBy === "string" ? item.grantedBy : null,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString()
    };
  });
}

function parseImage(value: unknown): ParsedBackup["image"] {
  if (value === null || value === undefined) {
    return null;
  }
  if (!isRecord(value) || typeof value.contentType !== "string" || typeof value.data !== "string") {
    throw badRequest("INVALID_BACKUP", "备份中的底图格式无效");
  }
  if (!LAYOUT_IMAGE_TYPES[value.contentType]) {
    throw badRequest("INVALID_BACKUP", "备份中的底图类型不受支持");
  }
  return validateLayoutImagePayload(value.contentType, value.data);
}

function parseBackup(input: unknown, currentSchemaVersion: number): ParsedBackup {
  if (!isRecord(input) || input.format !== BACKUP_FORMAT) {
    throw badRequest("INVALID_BACKUP", "不是 HomePivot 备份文件");
  }
  const schemaVersion = Number(input.schemaVersion);
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw badRequest("INVALID_BACKUP", "备份缺少有效的 schema 版本");
  }
  if (schemaVersion > currentSchemaVersion) {
    throw badRequest(
      "BACKUP_VERSION_UNSUPPORTED",
      `备份 schema 版本 ${schemaVersion} 高于当前支持的 ${currentSchemaVersion}，请先升级 HomePivot`
    );
  }
  if (input.features !== undefined) {
    if (!Array.isArray(input.features) || input.features.some((item) => typeof item !== "string")) {
      throw badRequest("INVALID_BACKUP", "备份能力标记格式无效");
    }
    for (const feature of input.features) {
      if (!(BACKUP_FEATURES as readonly string[]).includes(feature)) {
        throw badRequest(
          "BACKUP_FEATURE_UNSUPPORTED",
          `备份包含当前版本不支持的布局能力：${feature}，请先升级 HomePivot`
        );
      }
    }
  }
  if (!isRecord(input.data)) {
    throw badRequest("INVALID_BACKUP", "备份缺少数据段");
  }
  return {
    settings: parseSettings(input.data.settings),
    users: parseUsers(input.data.users),
    layouts: parseLayouts(input.data.layouts),
    rules: parseRules(input.data.rules),
    image: parseImage(input.data.layoutImage)
  };
}

export interface BackupImportResult {
  ok: true;
  schemaVersion: number;
  imported: {
    users: number;
    layouts: number;
    rules: number;
    image: boolean;
    settings: true;
  };
}

export function importBackup(context: AppContext, input: unknown, actor: string): BackupImportResult {
  const parsed = parseBackup(input, context.store.schemaVersion);

  // 底图先落盘，拿到新修订号后再绑定到户型，避免读取时因修订不一致重置对齐参数。
  const meta = parsed.image
    ? replaceLayoutImage(context, parsed.image.buffer, parsed.image.contentType, parsed.image.ext)
    : null;
  if (!parsed.image) {
    removeLayoutImage(context);
  }

  const layouts = parsed.layouts.map((layout) => ({
    ...layout,
    image: meta?.revision ?? null
  }));

  context.store.transaction(() => {
    // 恢复采用「替换」语义：清空本地账号、户型与规则后写入备份内容。
    // 网关账号不属于本地数据，保留不动；导入后所有会话失效，需重新登录。
    context.store.db.prepare("DELETE FROM sessions").run();
    context.store.db.prepare("DELETE FROM users WHERE id NOT LIKE 'gateway:%'").run();
    for (const user of parsed.users) {
      context.store.db.prepare(`
        INSERT INTO users(id, username, password_hash, role, disabled, created_at)
        VALUES(?, ?, ?, ?, ?, ?)
      `).run(user.id, user.username, user.passwordHash, user.role, user.disabled ? 1 : 0, user.createdAt);
    }

    context.store.db.prepare("DELETE FROM layouts").run();
    for (const layout of layouts) {
      context.store.db.prepare(`
        INSERT INTO layouts(id, name, data, updated_at) VALUES(?, ?, ?, ?)
      `).run(layout.id, layout.name, JSON.stringify(layout), layout.updatedAt);
    }

    context.store.db.prepare("DELETE FROM rules").run();
    for (const rule of parsed.rules) {
      context.store.db.prepare(`
        INSERT INTO rules(id, name, condition, action, mode, enabled, granted_by, created_at)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        rule.id || `rule-${Math.random().toString(36).slice(2)}`,
        rule.name,
        JSON.stringify(rule.condition),
        JSON.stringify(rule.action),
        rule.mode,
        rule.enabled ? 1 : 0,
        rule.grantedBy,
        rule.createdAt
      );
    }
  });

  // 事务提交后再更新运行时 HA 配置，确保 live 模式立即生效。
  context.saveSettings(parsed.settings);
  context.store.audit(
    actor,
    "backup",
    "import",
    `导入备份：账号 ${parsed.users.length}、户型 ${layouts.length}、规则 ${parsed.rules.length}${meta ? "、含底图" : ""}`
  );

  return {
    ok: true,
    schemaVersion: context.store.schemaVersion,
    imported: {
      users: parsed.users.length,
      layouts: layouts.length,
      rules: parsed.rules.length,
      image: Boolean(meta),
      settings: true
    }
  };
}
