import { AiGatewayError } from "./errors.js";
import type { AiEntityContext, DraftContext, DraftRule } from "./types.js";

const OPERATORS = new Set(["eq", "neq", "gt", "lt"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 从模型文本中取出 JSON；允许 Markdown 代码块或前后附带说明。 */
export function extractJsonObject(content: string): unknown {
  if (typeof content !== "string" || !content.trim()) {
    throw new AiGatewayError("AI_INVALID_RESPONSE", "模型未返回规则内容");
  }
  let text = content.trim().replace(/^\uFEFF/, "");
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new AiGatewayError("AI_INVALID_RESPONSE", "模型未返回可解析的规则 JSON");
  }
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    throw new AiGatewayError("AI_INVALID_RESPONSE", "模型返回的规则 JSON 无法解析");
  }
}

function readName(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿缺少名称");
  }
  const name = value.trim();
  if (name.length > 120) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿名称不能超过 120 个字符");
  }
  return name;
}

function readEntityId(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AiGatewayError("AI_INVALID_DRAFT", `规则草稿缺少${label}实体`);
  }
  return value.trim();
}

function readCondition(value: unknown): DraftRule["condition"] {
  if (!isRecord(value)) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿缺少触发条件");
  }
  const entityId = readEntityId(value.entityId, "触发条件");
  const operator = value.operator;
  if (typeof operator !== "string" || !OPERATORS.has(operator)) {
    throw new AiGatewayError(
      "AI_INVALID_DRAFT",
      `规则草稿的比较符无效：${String(operator ?? "（空）")}，只能是 eq / neq / gt / lt`
    );
  }
  let compareValue: string | number;
  if (typeof value.value === "number" && Number.isFinite(value.value)) {
    compareValue = value.value;
  } else if (typeof value.value === "string" && value.value.trim()) {
    compareValue = value.value.trim();
  } else {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿的比较值必须是非空字符串或有限数字");
  }
  return {
    entityId,
    operator: operator as DraftRule["condition"]["operator"],
    value: compareValue
  };
}

function readAction(value: unknown): DraftRule["action"] {
  if (!isRecord(value)) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿缺少动作");
  }
  const entityId = readEntityId(value.entityId, "动作目标");
  if (typeof value.service !== "string" || !value.service.trim()) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿缺少动作服务");
  }
  if (!isRecord(value.params)) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "规则草稿的动作参数必须是 JSON 对象");
  }
  return {
    entityId,
    service: value.service.trim(),
    params: value.params
  };
}

function findEntity(context: DraftContext, entityId: string): AiEntityContext | undefined {
  return context.entities.find((entity) => entity.id === entityId);
}

/**
 * 校验模型返回的草稿：结构、实体存在性、动作服务与目标实体域。
 * 任何不合法都抛出明确错误，不做静默兜底。
 */
export function parseDraftRule(content: string, context: DraftContext): DraftRule {
  const raw = extractJsonObject(content);
  if (!isRecord(raw)) {
    throw new AiGatewayError("AI_INVALID_DRAFT", "模型返回的规则不是 JSON 对象");
  }

  const draft: DraftRule = {
    name: readName(raw.name),
    condition: readCondition(raw.condition),
    action: readAction(raw.action)
  };

  const conditionEntity = findEntity(context, draft.condition.entityId);
  if (!conditionEntity) {
    throw new AiGatewayError("AI_UNKNOWN_ENTITY", `规则草稿引用了不存在的触发实体：${draft.condition.entityId}`);
  }
  const actionEntity = findEntity(context, draft.action.entityId);
  if (!actionEntity) {
    throw new AiGatewayError("AI_UNKNOWN_ENTITY", `规则草稿引用了不存在的动作实体：${draft.action.entityId}`);
  }

  if (context.services.length > 0 && !context.services.includes(draft.action.service)) {
    throw new AiGatewayError(
      "AI_UNSUPPORTED_SERVICE",
      `规则草稿使用了不支持的服务：${draft.action.service}（可用：${context.services.join("、")}）`
    );
  }
  const serviceDomain = draft.action.service.split(".")[0];
  if (serviceDomain !== actionEntity.domain) {
    throw new AiGatewayError(
      "AI_UNSUPPORTED_SERVICE",
      `规则草稿的服务 ${draft.action.service} 与目标实体 ${actionEntity.id} 的域不一致`
    );
  }

  return draft;
}
