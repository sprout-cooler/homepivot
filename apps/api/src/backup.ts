import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_LOCATION, validateLocationSettings, validateLayout } from "@homepivot/domain";
import type { BackupBundle, BackupUser, FloorLayout, HaSettings, LocationSettings, RuleDefinition } from "@homepivot/shared";
import type { AppContext } from "./context.js";
import { insertRuleRow, normalizeConditionGroupsInput, normalizeConditionsInput, normalizeTimeTriggerInput, ruleFromRow } from "./rules.js";
import {
  LAYOUT_IMAGE_TYPES,
  readLayoutImageBytes,
  readLayoutImageMeta,
  removeLayoutImage,
  replaceLayoutImage,
  validateLayoutImagePayload
} from "./layout-image.js";

const BACKUP_FORMAT = "homepivot-backup";
const BACKUP_FEATURES = ["polygon-rooms", "openings", "furniture", "rule-multi-condition", "rule-time-trigger", "rule-toggle"] as const;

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
    .map(ruleFromRow);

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
      location: context.locationSettings(),
      users,
      layouts,
      rules,
      layoutImage
    }
  };
}

interface ParsedBackup {
  settings: HaSettings;
  location: LocationSettings;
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

/** 旧备份没有位置字段时回退到默认位置，保证时间触发规则仍可导入。 */
function parseLocation(value: unknown): LocationSettings {
  if (value === undefined || value === null) {
    return { ...DEFAULT_LOCATION };
  }
  try {
    return validateLocationSettings(value);
  } catch (error) {
    throw badRequest("INVALID_BACKUP", `备份中的位置设置无效：${error instanceof Error ? error.message : "未知错误"}`);
  }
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
    if (!isRecord(item) || !isRecord(item.action)) {
      throw badRequest("INVALID_BACKUP", "备份中的规则条目格式无效");
    }
    const action = item.action;
    if (
      typeof action.entityId !== "string" || !action.entityId ||
      typeof action.service !== "string" || !action.service
    ) {
      throw badRequest("INVALID_BACKUP", "备份中的规则缺少动作");
    }
    let conditions;
    let conditionGroups;
    let timeTrigger;
    try {
      conditions = normalizeConditionsInput(item.conditions);
      if (!conditions && item.condition !== undefined) {
        conditions = normalizeConditionsInput([item.condition]);
      }
      conditionGroups = normalizeConditionGroupsInput(item.conditionGroups) ?? undefined;
      timeTrigger = normalizeTimeTriggerInput(item.timeTrigger);
    } catch (error) {
      throw badRequest("INVALID_BACKUP", `备份中的规则条件无效：${error instanceof Error ? error.message : "未知错误"}`);
    }
    if (!conditions) {
      throw badRequest("INVALID_BACKUP", "备份中的规则缺少条件");
    }
    const triggerType = item.triggerType === "time" || (item.triggerType === undefined && timeTrigger)
      ? "time"
      : "state";
    if (triggerType === "time" && !timeTrigger) {
      throw badRequest("INVALID_BACKUP", "备份中的时间触发规则缺少时间配置");
    }
    return {
      id: String(item.id ?? ""),
      name: String(item.name ?? "未命名规则"),
      condition: conditions[0],
      conditions,
      conditionGroups,
      triggerType,
      timeTrigger: triggerType === "time" ? timeTrigger : null,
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
    location: parseLocation(input.data.location),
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
      insertRuleRow(context.store, {
        ...rule,
        id: rule.id || `rule-${Math.random().toString(36).slice(2)}`
      });
    }
  });

  // 事务提交后再更新运行时 HA 配置与位置，确保 live 模式与日出日落立即生效。
  context.saveSettings(parsed.settings);
  context.saveLocationSettings(parsed.location);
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
