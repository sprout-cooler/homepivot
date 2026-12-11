import type { AiSettings, RuleAction, RuleCondition } from "@homepivot/shared";

/** 目前内置的 OpenAI 兼容协议；新增同类服务时注册新的 provider 类型即可。 */
export const PROVIDER_OPENAI_COMPATIBLE = "openai-compatible";

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/** 提供给模型的最小实体上下文，不包含属性等敏感或冗余字段。 */
export interface AiEntityContext {
  id: string;
  name: string;
  domain: string;
  state: string;
}

export interface DraftRequest {
  text: string;
}

export interface DraftContext {
  entities: AiEntityContext[];
  /** 当前允许下发的动作服务，用于校验模型给出的动作。 */
  services: string[];
}

export interface DraftRule {
  name: string;
  condition: RuleCondition;
  action: RuleAction;
}

/** provider 只负责「把消息发给模型并取回文本」，结构化校验由 AiGateway 统一完成。 */
export interface AiProvider {
  readonly kind: string;
  generate(messages: ChatMessage[]): Promise<string>;
}

export interface AiProviderDependencies {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export type AiProviderFactory = (settings: AiSettings, dependencies?: AiProviderDependencies) => AiProvider;
