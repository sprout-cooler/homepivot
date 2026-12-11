import type { RuleCondition, RuleConditionGroup, RuleDefinition, RuleTimeTrigger } from "@homepivot/shared";
import { parseClockTime } from "@homepivot/domain";
import type { Store } from "@homepivot/storage";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

const OPERATORS = new Set(["eq", "neq", "gt", "lt"]);

function parseCondition(value: unknown): RuleCondition | null {
  if (!isRecord(value)) {
    return null;
  }
  const entityId = typeof value.entityId === "string" ? value.entityId.trim() : "";
  if (!entityId) {
    return null;
  }
  const operator = typeof value.operator === "string" && OPERATORS.has(value.operator)
    ? value.operator as RuleCondition["operator"]
    : "eq";
  const rawValue = value.value;
  const compareValue = typeof rawValue === "number" && Number.isFinite(rawValue)
    ? rawValue
    : String(rawValue ?? "");
  return { entityId, operator, value: compareValue };
}

/** 解析多条件数组；缺省或空数组返回 null，让调用方决定是否回退单条件。 */
export function normalizeConditionsInput(value: unknown): RuleCondition[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const conditions = value.map(parseCondition);
  if (conditions.some((condition) => !condition)) {
    throw new Error("规则条件不完整：每个条件都需要 entityId");
  }
  return conditions as RuleCondition[];
}

/** 解析预留的分组结构（AND/OR），当前只做结构校验与持久化。 */
export function normalizeConditionGroupsInput(value: unknown): RuleConditionGroup[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  return value.map((item) => {
    if (!isRecord(item) || !Array.isArray(item.conditions)) {
      throw new Error("规则条件分组格式无效");
    }
    const conditions = normalizeConditionsInput(item.conditions);
    if (!conditions) {
      throw new Error("规则条件分组不能为空");
    }
    return {
      logic: item.logic === "or" ? "or" : "and",
      conditions
    };
  });
}

export function normalizeTimeTriggerInput(value: unknown): RuleTimeTrigger | null {
  if (!isRecord(value)) {
    return null;
  }
  const kind = value.kind === "clock" || value.kind === "sun" ? value.kind : null;
  if (!kind) {
    throw new Error("时间触发类型只能是 clock 或 sun");
  }
  const at = typeof value.at === "string" ? value.at.trim() : "";
  if (kind === "clock" && !parseClockTime(at)) {
    throw new Error("固定时间触发需要 HH:MM 格式的时间");
  }
  if (kind === "sun" && at !== "sunrise" && at !== "sunset") {
    throw new Error("日出日落触发只能是 sunrise 或 sunset");
  }
  const offsetMinutes = value.offsetMinutes === undefined || value.offsetMinutes === null
    ? 0
    : Number(value.offsetMinutes);
  if (!Number.isFinite(offsetMinutes) || Math.abs(offsetMinutes) > 1440) {
    throw new Error("日出日落偏移必须在 -1440 到 1440 分钟之间");
  }
  return {
    kind,
    at,
    offsetMinutes: Math.round(offsetMinutes)
  };
}

/** 从数据库行还原规则，旧行缺少新列时回退到单条件/状态触发。 */
export function ruleFromRow(row: Record<string, unknown>): RuleDefinition {
  const rawCondition = parseJson<unknown>(row.condition, null);
  const parsedCondition = parseCondition(rawCondition) ?? { entityId: "", operator: "eq", value: "" };
  const conditions = normalizeConditionsInput(parseJson<unknown>(row.conditions, null));
  const conditionGroups = normalizeConditionGroupsInput(parseJson<unknown>(row.condition_groups, null));
  const rawTimeTrigger = parseJson<unknown>(row.time_trigger, null);
  let timeTrigger: RuleTimeTrigger | null = null;
  if (rawTimeTrigger) {
    try {
      timeTrigger = normalizeTimeTriggerInput(rawTimeTrigger);
    } catch {
      timeTrigger = null;
    }
  }
  const triggerType = row.trigger_type === "time" || (row.trigger_type === undefined && timeTrigger)
    ? "time"
    : "state";
  return {
    id: String(row.id),
    name: String(row.name),
    condition: parsedCondition,
    conditions: conditions ?? undefined,
    conditionGroups: conditionGroups ?? undefined,
    triggerType,
    timeTrigger,
    action: parseJson(row.action, { entityId: "", service: "", params: {} }),
    mode: String(row.mode) === "auto" ? "auto" : "suggest",
    enabled: Number(row.enabled) === 1,
    grantedBy: row.granted_by ? String(row.granted_by) : null,
    createdAt: String(row.created_at)
  };
}

/** 把规则写回数据库；所有 JSON 字段统一在这里序列化。 */
export function insertRuleRow(store: Store, rule: RuleDefinition): void {
  store.db.prepare(`
    INSERT INTO rules(
      id, name, condition, conditions, condition_groups, trigger_type, time_trigger,
      action, mode, enabled, granted_by, created_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rule.id,
    rule.name,
    JSON.stringify(rule.condition),
    rule.conditions && rule.conditions.length > 0 ? JSON.stringify(rule.conditions) : null,
    rule.conditionGroups && rule.conditionGroups.length > 0 ? JSON.stringify(rule.conditionGroups) : null,
    rule.triggerType ?? "state",
    rule.timeTrigger ? JSON.stringify(rule.timeTrigger) : null,
    JSON.stringify(rule.action),
    rule.mode,
    rule.enabled ? 1 : 0,
    rule.grantedBy,
    rule.createdAt
  );
}

/** 备份导入时按规则定义更新已有行或插入新行。 */
export function upsertRuleRow(store: Store, rule: RuleDefinition): void {
  store.db.prepare(`
    INSERT INTO rules(
      id, name, condition, conditions, condition_groups, trigger_type, time_trigger,
      action, mode, enabled, granted_by, created_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      condition = excluded.condition,
      conditions = excluded.conditions,
      condition_groups = excluded.condition_groups,
      trigger_type = excluded.trigger_type,
      time_trigger = excluded.time_trigger,
      action = excluded.action,
      mode = excluded.mode,
      enabled = excluded.enabled,
      granted_by = excluded.granted_by,
      created_at = excluded.created_at
  `).run(
    rule.id,
    rule.name,
    JSON.stringify(rule.condition),
    rule.conditions && rule.conditions.length > 0 ? JSON.stringify(rule.conditions) : null,
    rule.conditionGroups && rule.conditionGroups.length > 0 ? JSON.stringify(rule.conditionGroups) : null,
    rule.triggerType ?? "state",
    rule.timeTrigger ? JSON.stringify(rule.timeTrigger) : null,
    JSON.stringify(rule.action),
    rule.mode,
    rule.enabled ? 1 : 0,
    rule.grantedBy,
    rule.createdAt
  );
}
