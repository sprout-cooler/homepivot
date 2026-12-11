import type { AiSettings } from "@homepivot/shared";
import { AiGatewayError } from "./errors.js";
import {
  PROVIDER_OPENAI_COMPATIBLE,
  type AiProvider,
  type AiProviderDependencies,
  type AiProviderFactory,
  type ChatMessage
} from "./types.js";

/**
 * OpenAI 兼容的对话补全 provider。
 * 只依赖 baseURL + apiKey + model，可对接任何实现 /chat/completions 的服务。
 */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly kind = PROVIDER_OPENAI_COMPATIBLE;

  private readonly settings: AiSettings;
  private readonly dependencies: AiProviderDependencies;

  constructor(settings: AiSettings, dependencies: AiProviderDependencies = {}) {
    this.settings = settings;
    this.dependencies = dependencies;
  }

  async generate(messages: ChatMessage[]): Promise<string> {
    const baseUrl = this.settings.baseUrl.trim().replace(/\/+$/, "");
    if (!baseUrl) {
      throw new AiGatewayError("AI_NOT_CONFIGURED", "尚未配置 AI 模型服务地址");
    }
    const fetchImpl = this.dependencies.fetch ?? fetch;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.dependencies.timeoutMs ?? 30_000);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.settings.apiKey.trim()) {
      headers.Authorization = `Bearer ${this.settings.apiKey.trim()}`;
    }

    try {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: this.settings.model.trim(),
            messages,
            temperature: 0,
            stream: false
          })
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new AiGatewayError("AI_REQUEST_FAILED", `模型服务请求失败：${reason}`);
      }

      if (!response.ok) {
        throw new AiGatewayError("AI_REQUEST_FAILED", `模型服务返回 ${response.status}`);
      }

      let payload: { choices?: Array<{ message?: { content?: unknown } }> };
      try {
        payload = (await response.json()) as typeof payload;
      } catch {
        throw new AiGatewayError("AI_INVALID_RESPONSE", "模型服务响应不是有效 JSON");
      }

      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new AiGatewayError("AI_INVALID_RESPONSE", "模型服务未返回规则内容");
      }
      return content;
    } finally {
      clearTimeout(timeout);
    }
  }
}

const providerFactories = new Map<string, AiProviderFactory>();

/** 注册一种模型服务。以后新增同类服务时实现 AiProvider 并在这里登记即可。 */
export function registerAiProvider(kind: string, factory: AiProviderFactory): void {
  const key = kind.trim();
  if (!key) {
    throw new AiGatewayError("AI_UNKNOWN_PROVIDER", "模型服务类型不能为空");
  }
  providerFactories.set(key, factory);
}

export function listAiProviders(): string[] {
  return [...providerFactories.keys()];
}

/** 判断设置是否足以发起一次模型请求。apiKey 可留空，便于本地无鉴权的兼容服务。 */
export function isAiConfigured(settings: Partial<AiSettings> | null | undefined): boolean {
  if (!settings) {
    return false;
  }
  return Boolean(
    String(settings.baseUrl ?? "").trim()
      && String(settings.model ?? "").trim()
  );
}

export function createAiProvider(settings: AiSettings, dependencies: AiProviderDependencies = {}): AiProvider {
  if (!isAiConfigured(settings)) {
    throw new AiGatewayError(
      "AI_NOT_CONFIGURED",
      "尚未配置 AI 模型服务，请先在「连接设置 → AI 模型服务」中填写服务地址与模型"
    );
  }
  const kind = settings.provider.trim() || PROVIDER_OPENAI_COMPATIBLE;
  const factory = providerFactories.get(kind);
  if (!factory) {
    throw new AiGatewayError("AI_UNKNOWN_PROVIDER", `不支持的模型服务类型：${kind}`);
  }
  return factory(settings, dependencies);
}

registerAiProvider(
  PROVIDER_OPENAI_COMPATIBLE,
  (settings, dependencies) => new OpenAiCompatibleProvider(settings, dependencies)
);
