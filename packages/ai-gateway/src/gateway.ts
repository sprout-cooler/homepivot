import { AiGatewayError } from "./errors.js";
import { parseDraftRule } from "./validation.js";
import type { AiProvider, ChatMessage, DraftContext, DraftRequest, DraftRule } from "./types.js";

export function buildDraftMessages(text: string, context: DraftContext): ChatMessage[] {
  const entityLines = context.entities.length > 0
    ? context.entities
      .map((entity) => `- ${entity.id}（名称：${entity.name}，域：${entity.domain}，当前状态：${entity.state}）`)
      .join("\n")
    : "（当前没有可用实体）";
  const serviceLine = context.services.length > 0 ? context.services.join("、") : "（无）";

  const system = [
    "你是 HomePivot 的智能家居规则草拟助手。",
    "只输出一个 JSON 对象，不要输出解释、Markdown 代码块或多余文字。",
    'JSON 结构：{"name": string, "condition": {"entityId": string, "operator": "eq"|"neq"|"gt"|"lt", "value": string|number}, "action": {"entityId": string, "service": string, "params": object}}。',
    "condition.entityId 和 action.entityId 必须来自给定的实体列表，不能虚构实体。",
    `action.service 只能取以下值：${serviceLine}。`,
    "action.service 的域必须与 action.entityId 的域一致。",
    "condition.value 用字符串表示状态，或用有限数字表示数值比较。",
    "action.params 必须是 JSON 对象，没有参数时使用 {}。",
    "name 用简洁中文概括规则。"
  ].join("\n");

  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `可用实体：\n${entityLines}\n\n规则描述：${text}`
    }
  ];
}

/**
 * AI 网关：负责组织提示词、调用 provider，并对模型输出做统一的结构化校验。
 * provider 可替换，校验逻辑只有一份。
 */
export class AiGateway {
  private readonly provider: AiProvider;

  constructor(provider: AiProvider) {
    this.provider = provider;
  }

  get providerKind(): string {
    return this.provider.kind;
  }

  async draftRule(request: DraftRequest, context: DraftContext): Promise<DraftRule> {
    const text = typeof request.text === "string" ? request.text.trim() : "";
    if (!text) {
      throw new AiGatewayError("AI_EMPTY_DESCRIPTION", "请先填写规则描述");
    }
    const content = await this.provider.generate(buildDraftMessages(text, context));
    return parseDraftRule(content, context);
  }
}
