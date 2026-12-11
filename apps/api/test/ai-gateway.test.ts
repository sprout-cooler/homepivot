import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";
import { registerAiProvider } from "@homepivot/ai-gateway";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-ai-test-"));
  dirs.push(dataDir);
  const context = createContext({
    dataDir,
    gatewayMode: true,
    gatewayPrefix: "/app/homepivot",
    socketPath: ""
  });
  const app = await buildApp(context);
  instances.push({ context, app });
  return { context, app };
}

afterEach(async () => {
  while (instances.length > 0) {
    const instance = instances.pop() as { context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> };
    await instance.app.close();
    instance.context.store.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop() as string, { recursive: true, force: true });
  }
});

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000"
};
const memberHeaders = { "x-trim-username": "member", "x-trim-isadmin": "false" };

const validDraft = {
  name: "客厅灯打开时关闭卧室风扇",
  condition: { entityId: "light.living", operator: "eq", value: "on" },
  action: { entityId: "fan.bedroom", service: "fan.turn_off", params: {} }
};

function registerStub(kind: string, draft: unknown): void {
  registerAiProvider(kind, () => ({
    kind,
    generate: async () => JSON.stringify(draft)
  }));
}

async function configure(app: Awaited<ReturnType<typeof buildApp>>, provider: string) {
  const response = await app.inject({
    method: "PUT",
    url: "/api/v1/settings/ai",
    headers: adminHeaders,
    payload: {
      provider,
      baseUrl: "http://stub.local/v1",
      model: "stub-model",
      apiKey: "stub-key"
    }
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

describe("AI 规则草稿接口", () => {
  it("未配置模型服务时返回明确提示，且不影响原有规则功能", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });

    const settings = await app.inject({ method: "GET", url: "/api/v1/settings/ai", headers: adminHeaders });
    expect(settings.statusCode).toBe(200);
    expect(settings.json()).toEqual({
      provider: "openai-compatible",
      baseUrl: "",
      model: "",
      configured: false
    });
    expect(JSON.stringify(settings.json())).not.toContain("apiKey");

    const draft = await app.inject({
      method: "POST",
      url: "/api/v1/rules/draft",
      headers: adminHeaders,
      payload: { text: "客厅灯打开时关闭卧室风扇" }
    });
    expect(draft.statusCode).toBe(409);
    expect(draft.json().error.code).toBe("AI_NOT_CONFIGURED");
    expect(draft.json().error.message).toContain("AI 模型服务");

    // 原有手工建规则链路必须保持可用。
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "手工规则",
        condition: { entityId: "light.living", operator: "eq", value: "on" },
        action: { entityId: "fan.bedroom", service: "fan.turn_off", params: {} }
      }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().mode).toBe("suggest");
  });

  it("配置 provider 后可生成草稿，并隐藏密钥", async () => {
    const { app } = await setup();
    registerStub("stub-server-ok", validDraft);
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    const saved = await configure(app, "stub-server-ok");
    expect(saved.configured).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("stub-key");

    const draft = await app.inject({
      method: "POST",
      url: "/api/v1/rules/draft",
      headers: adminHeaders,
      payload: { text: "客厅灯打开时关闭卧室风扇" }
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json()).toEqual(validDraft);
  });

  it("模型草稿引用不存在的实体时返回明确错误，不落库", async () => {
    const { app } = await setup();
    registerStub("stub-server-missing", {
      ...validDraft,
      action: { entityId: "fan.missing", service: "fan.turn_off", params: {} }
    });
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await configure(app, "stub-server-missing");

    const draft = await app.inject({
      method: "POST",
      url: "/api/v1/rules/draft",
      headers: adminHeaders,
      payload: { text: "关闭不存在的风扇" }
    });
    expect(draft.statusCode).toBe(400);
    expect(draft.json().error.code).toBe("AI_UNKNOWN_ENTITY");
    expect(draft.json().error.message).toContain("fan.missing");

    const rules = await app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders });
    expect(rules.json()).toHaveLength(0);
  });

  it("草稿结构不合法时返回 AI_INVALID_DRAFT", async () => {
    const { app } = await setup();
    registerStub("stub-server-broken", { name: "", condition: {}, action: {} });
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await configure(app, "stub-server-broken");

    const draft = await app.inject({
      method: "POST",
      url: "/api/v1/rules/draft",
      headers: adminHeaders,
      payload: { text: "随便写点" }
    });
    expect(draft.statusCode).toBe(400);
    expect(draft.json().error.code).toBe("AI_INVALID_DRAFT");
  });

  it("成员不能生成草稿或读取 AI 设置，未知 provider 在保存时被拒绝", async () => {
    const { app } = await setup();
    const memberDraft = await app.inject({
      method: "POST",
      url: "/api/v1/rules/draft",
      headers: memberHeaders,
      payload: { text: "客厅灯打开时关闭卧室风扇" }
    });
    expect(memberDraft.statusCode).toBe(403);

    const memberSettings = await app.inject({ method: "GET", url: "/api/v1/settings/ai", headers: memberHeaders });
    expect(memberSettings.statusCode).toBe(403);

    const unknown = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/ai",
      headers: adminHeaders,
      payload: { provider: "not-exist", baseUrl: "http://x", model: "m" }
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.code).toBe("INVALID_INPUT");
  });
});
