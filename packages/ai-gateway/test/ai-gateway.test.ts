import { describe, expect, it } from "vitest";
import {
  AiGateway,
  AiGatewayError,
  createAiProvider,
  isAiConfigured,
  parseDraftRule,
  registerAiProvider,
  type AiProvider,
  type ChatMessage,
  type DraftContext
} from "../src/index";

const context: DraftContext = {
  entities: [
    { id: "light.living", name: "客厅灯", domain: "light", state: "off" },
    { id: "fan.bedroom", name: "卧室风扇", domain: "fan", state: "off" },
    { id: "climate.hall", name: "走廊温控", domain: "climate", state: "heat" }
  ],
  services: ["light.turn_on", "light.turn_off", "fan.turn_on", "fan.turn_off", "climate.set_temperature"]
};

function draftJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name: "客厅灯打开时关闭卧室风扇",
    condition: { entityId: "light.living", operator: "eq", value: "on" },
    action: { entityId: "fan.bedroom", service: "fan.turn_off", params: {} },
    ...overrides
  });
}

function expectCode(run: () => unknown, code: string): AiGatewayError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).code).toBe(code);
    return error as AiGatewayError;
  }
  throw new Error(`预期抛出 ${code}，但没有抛出异常`);
}

async function expectCodeAsync(run: () => Promise<unknown>, code: string): Promise<AiGatewayError> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).code).toBe(code);
    return error as AiGatewayError;
  }
  throw new Error(`预期抛出 ${code}，但没有抛出异常`);
}

class StubProvider implements AiProvider {
  readonly kind = "stub";
  messages: ChatMessage[] = [];

  constructor(private readonly content: string) {
  }

  async generate(messages: ChatMessage[]): Promise<string> {
    this.messages = messages;
    return this.content;
  }
}

describe("provider 抽象", () => {
  it("AiGateway 通过 provider 接口生成草稿，并把实体上下文写入提示词", async () => {
    const provider = new StubProvider(draftJson());
    const gateway = new AiGateway(provider);
    const draft = await gateway.draftRule({ text: "客厅灯打开后关闭卧室风扇" }, context);

    expect(gateway.providerKind).toBe("stub");
    expect(draft).toEqual({
      name: "客厅灯打开时关闭卧室风扇",
      condition: { entityId: "light.living", operator: "eq", value: "on" },
      action: { entityId: "fan.bedroom", service: "fan.turn_off", params: {} }
    });
    expect(provider.messages).toHaveLength(2);
    expect(provider.messages[0].content).toContain("只输出一个 JSON 对象");
    expect(provider.messages[1].content).toContain("light.living");
    expect(provider.messages[0].content).toContain("fan.turn_off");
  });

  it("可以通过注册表扩展新的 provider 类型", async () => {
    registerAiProvider("registered-stub", (settings) => new StubProvider(
      draftJson({ name: `来自 ${settings.model}` })
    ));
    const provider = createAiProvider({
      provider: "registered-stub",
      baseUrl: "http://stub.local/v1",
      apiKey: "",
      model: "stub-model"
    }, { timeoutMs: 10 });

    expect(provider.kind).toBe("stub");
    const draft = await new AiGateway(provider).draftRule({ text: "任意描述" }, context);
    expect(draft.name).toBe("来自 stub-model");
  });
});

describe("OpenAI 兼容 provider", () => {
  it("按配置拼接请求并解析 choices[0].message.content", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({
        choices: [{ message: { content: draftJson() } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;

    const provider = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "https://example.test/v1/",
      apiKey: "secret-key",
      model: "test-model"
    }, { fetch: fakeFetch });

    const content = await provider.generate([
      { role: "system", content: "system" },
      { role: "user", content: "user" }
    ]);

    expect(content).toBe(draftJson());
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://example.test/v1/chat/completions");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret-key");
    const body = JSON.parse(String(calls[0].init.body)) as {
      model: string;
      messages: ChatMessage[];
      temperature: number;
    };
    expect(body.model).toBe("test-model");
    expect(body.messages).toHaveLength(2);
    expect(body.temperature).toBe(0);
  });

  it("本地无鉴权服务可以不发送 Authorization", async () => {
    let headers: Record<string, string> = {};
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      headers = init?.headers as Record<string, string>;
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }));
    }) as typeof fetch;
    const provider = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "http://localhost:11434/v1",
      apiKey: "",
      model: "local-model"
    }, { fetch: fakeFetch });

    await provider.generate([{ role: "user", content: "hi" }]);
    expect(headers.Authorization).toBeUndefined();
  });

  it("上游非 2xx 时抛出 AI_REQUEST_FAILED", async () => {
    const provider = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model"
    }, {
      fetch: (async () => new Response("nope", { status: 503 })) as typeof fetch
    });

    const error = await expectCodeAsync(() => provider.generate([{ role: "user", content: "hi" }]), "AI_REQUEST_FAILED");
    expect(error.message).toContain("503");
  });

  it("上游返回非 JSON 或缺少内容时抛出 AI_INVALID_RESPONSE", async () => {
    const brokenJson = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model"
    }, {
      fetch: (async () => new Response("not-json", { status: 200 })) as typeof fetch
    });
    await expectCodeAsync(() => brokenJson.generate([{ role: "user", content: "hi" }]), "AI_INVALID_RESPONSE");

    const emptyContent = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model"
    }, {
      fetch: (async () => new Response(JSON.stringify({ choices: [{ message: { content: "  " } }] }))) as typeof fetch
    });
    await expectCodeAsync(() => emptyContent.generate([{ role: "user", content: "hi" }]), "AI_INVALID_RESPONSE");
  });

  it("网络异常时抛出 AI_REQUEST_FAILED", async () => {
    const provider = createAiProvider({
      provider: "openai-compatible",
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model"
    }, {
      fetch: (async () => {
        throw new Error("connection refused");
      }) as typeof fetch
    });

    const error = await expectCodeAsync(() => provider.generate([{ role: "user", content: "hi" }]), "AI_REQUEST_FAILED");
    expect(error.message).toContain("connection refused");
  });
});

describe("模型配置", () => {
  it("服务地址或模型为空时视为未配置", () => {
    expect(isAiConfigured(null)).toBe(false);
    expect(isAiConfigured({ provider: "openai-compatible", baseUrl: "", apiKey: "key", model: "model" })).toBe(false);
    expect(isAiConfigured({ provider: "openai-compatible", baseUrl: "http://x", apiKey: "", model: "" })).toBe(false);
    expect(isAiConfigured({ provider: "openai-compatible", baseUrl: "http://x", apiKey: "", model: "m" })).toBe(true);
  });

  it("未配置时抛出 AI_NOT_CONFIGURED，未知类型抛出 AI_UNKNOWN_PROVIDER", () => {
    expectCode(() => createAiProvider({
      provider: "openai-compatible",
      baseUrl: "",
      apiKey: "",
      model: ""
    }), "AI_NOT_CONFIGURED");

    expectCode(() => createAiProvider({
      provider: "not-exist",
      baseUrl: "http://x",
      apiKey: "key",
      model: "model"
    }), "AI_UNKNOWN_PROVIDER");
  });
});

describe("草稿解析与结构化校验", () => {
  it("接受纯 JSON 和 Markdown 代码块两种输出", () => {
    const plain = parseDraftRule(draftJson(), context);
    expect(plain.condition.value).toBe("on");

    const fenced = parseDraftRule(`说明文字\n\`\`\`json\n${draftJson()}\n\`\`\`\n结尾`, context);
    expect(fenced.action.service).toBe("fan.turn_off");
  });

  it("非法 JSON 或非对象输出抛出 AI_INVALID_RESPONSE / AI_INVALID_DRAFT", () => {
    expectCode(() => parseDraftRule("这不是 JSON", context), "AI_INVALID_RESPONSE");
    expectCode(() => parseDraftRule("[1,2,3]", context), "AI_INVALID_RESPONSE");
    expectCode(() => parseDraftRule(JSON.stringify(["not", "object"]), context), "AI_INVALID_RESPONSE");
  });

  it("引用不存在的实体时明确报错", () => {
    const conditionError = expectCode(() => parseDraftRule(draftJson({
      condition: { entityId: "light.missing", operator: "eq", value: "on" }
    }), context), "AI_UNKNOWN_ENTITY");
    expect(conditionError.message).toContain("light.missing");

    const actionError = expectCode(() => parseDraftRule(draftJson({
      action: { entityId: "fan.missing", service: "fan.turn_off", params: {} }
    }), context), "AI_UNKNOWN_ENTITY");
    expect(actionError.message).toContain("fan.missing");
  });

  it("非法比较符、比较值、参数与名称都明确报错", () => {
    expectCode(() => parseDraftRule(draftJson({
      condition: { entityId: "light.living", operator: "contains", value: "on" }
    }), context), "AI_INVALID_DRAFT");

    expectCode(() => parseDraftRule(draftJson({
      condition: { entityId: "light.living", operator: "eq", value: "" }
    }), context), "AI_INVALID_DRAFT");

    expectCode(() => parseDraftRule(draftJson({
      action: { entityId: "fan.bedroom", service: "fan.turn_off", params: [] }
    }), context), "AI_INVALID_DRAFT");

    expectCode(() => parseDraftRule(draftJson({ name: "  " }), context), "AI_INVALID_DRAFT");
  });

  it("不支持的服务或服务域与实体不一致时明确报错", () => {
    const unsupported = expectCode(() => parseDraftRule(draftJson({
      action: { entityId: "fan.bedroom", service: "light.turn_off", params: {} }
    }), context), "AI_UNSUPPORTED_SERVICE");
    expect(unsupported.message).toContain("fan.bedroom");

    expectCode(() => parseDraftRule(draftJson({
      action: { entityId: "fan.bedroom", service: "fan.explode", params: {} }
    }), context), "AI_UNSUPPORTED_SERVICE");
  });

  it("空描述在调用 provider 之前就被拒绝", async () => {
    const provider = new StubProvider(draftJson());
    const gateway = new AiGateway(provider);
    await expectCodeAsync(() => gateway.draftRule({ text: "   " }, context), "AI_EMPTY_DESCRIPTION");
    expect(provider.messages).toHaveLength(0);
  });
});
