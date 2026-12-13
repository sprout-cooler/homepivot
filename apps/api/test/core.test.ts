import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-test-"));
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

describe("HomePivot P0 核心闭环", () => {
  it("健康检查同时挂载根路径与网关前缀", async () => {
    const { app } = await setup();
    const root = await app.inject({ method: "GET", url: "/api/v1/health" });
    const prefixed = await app.inject({ method: "GET", url: "/app/homepivot/api/v1/health" });
    expect(root.statusCode).toBe(200);
    expect(root.json().status).toBe("ok");
    expect(prefixed.statusCode).toBe(200);
  });

  it("未登录用户不能读取实体", async () => {
    const { app } = await setup();
    const response = await app.inject({ method: "GET", url: "/api/v1/entities" });
    expect(response.statusCode).toBe(401);
  });

  it("管理员可以同步实体并控制允许列表内的设备", async () => {
    const { app } = await setup();
    const sync = await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    expect(sync.statusCode).toBe(200);
    expect(sync.json().count).toBe(4);

    const allow = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      headers: adminHeaders,
      payload: { allowedTargets: ["light.living"] }
    });
    expect(allow.statusCode).toBe(200);

    const allowed = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "light.living", action: "light.turn_on", params: {} }
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().status).toBe("confirmed");

    const blocked = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "fan.bedroom", action: "fan.turn_on", params: {} }
    });
    expect(blocked.json().status).toBe("rejected");
  });

  it("实体来源随同步落库，状态变化后仍然保留", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });

    const first = await app.inject({ method: "GET", url: "/api/v1/entities", headers: adminHeaders });
    const sources = new Map((first.json() as Array<{ id: string; source: string }>).map((item) => [item.id, item.source]));
    expect(sources.get("light.living")).toBe("xiaomi_miio");
    expect(sources.get("fan.bedroom")).toBe("mqtt");
    expect(sources.get("cover.window")).toBe("tuya");
    expect(sources.get("climate.hall")).toBe("zha");

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    const second = await app.inject({ method: "GET", url: "/api/v1/entities", headers: adminHeaders });
    const light = (second.json() as Array<{ id: string; source: string; state: string }>)
      .find((item) => item.id === "light.living");
    expect(light?.state).toBe("on");
    expect(light?.source).toBe("xiaomi_miio");
  });

  it("规则默认仅建议，授权后才会自动执行", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      headers: adminHeaders,
      payload: { allowedTargets: ["light.living"] }
    });
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "客厅灯开启时关闭",
        condition: { entityId: "light.living", operator: "eq", value: "on" },
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });
    expect(created.json().mode).toBe("suggest");
    expect(created.json().grantedBy).toBeNull();

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    let runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json().some((run: { status: string }) => run.status === "suggested")).toBe(true);

    await app.inject({
      method: "POST",
      url: `/api/v1/rules/${created.json().id}/grant`,
      headers: adminHeaders
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "off" }
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json().some((run: { status: string }) => run.status === "executed")).toBe(true);
  });

  it("规则条件只对条件实体生效，其他实体变化不触发", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "客厅灯开启时关闭",
        condition: { entityId: "light.living", operator: "eq", value: "on" },
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });

    // 另一个实体变成同样的 "on" 状态，不应触发客厅灯规则。
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/fan.bedroom/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    let runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(0);

    // 条件实体本身变化时，规则仍然要正常触发。
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json().some((run: { status: string }) => run.status === "suggested")).toBe(true);
  });

  it("成员可以访问实体但不能查看审计", async () => {
    const { app } = await setup();
    const memberHeaders = { "x-trim-username": "member", "x-trim-isadmin": "false" };
    const entities = await app.inject({ method: "GET", url: "/api/v1/entities", headers: memberHeaders });
    expect(entities.statusCode).toBe(200);
    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: memberHeaders });
    expect(audit.statusCode).toBe(403);
  });

  it("未登录不能建立实时连接", async () => {
    const { app } = await setup();
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const result = await new Promise<{ code: number; frame: string | null }>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/events`);
      let frame: string | null = null;
      socket.onmessage = (event) => {
        frame = String(event.data);
      };
      socket.onerror = () => {
        // 连接被服务端主动关闭，错误事件先于 close 到达属正常现象。
      };
      socket.onclose = (event) => resolve({ code: event.code, frame });
    });
    expect(result.frame).toContain("UNAUTHORIZED");
    expect(result.code).toBe(4401);
  });

  it("前端静态目录可被正确解析并提供页面", async () => {
    const webDir = mkdtempSync(join(tmpdir(), "homepivot-web-"));
    dirs.push(webDir);
    writeFileSync(join(webDir, "index.html"), "<!doctype html><head><base href=\"./\" /></head><title>家枢 HomePivot</title>");
    mkdirSync(join(webDir, "assets"), { recursive: true });
    writeFileSync(join(webDir, "assets", "app.js"), "console.log(1)");
    process.env.HOMEPIVOT_WEB_DIR = webDir;
    try {
      const { app } = await setup();
      const root = await app.inject({ method: "GET", url: "/" });
      expect(root.statusCode).toBe(200);
      expect(root.body).toContain("家枢 HomePivot");

      const asset = await app.inject({ method: "GET", url: "/assets/app.js" });
      expect(asset.statusCode).toBe(200);

      // 网关前缀下的前端路径同样要能落到页面。
      const prefixed = await app.inject({ method: "GET", url: "/app/homepivot/" });
      expect(prefixed.statusCode).toBe(200);
      expect(prefixed.body).toContain("家枢 HomePivot");
    } finally {
      delete process.env.HOMEPIVOT_WEB_DIR;
    }
  });

  it("入口页注入运行期 base 前缀，静态资源缺失时如实 404", async () => {
    const webDir = mkdtempSync(join(tmpdir(), "homepivot-web-"));
    dirs.push(webDir);
    writeFileSync(join(webDir, "index.html"), "<!doctype html><head><base href=\"./\" /></head><title>家枢 HomePivot</title>");
    process.env.HOMEPIVOT_WEB_DIR = webDir;
    try {
      const { app } = await setup();

      // base 必须被替换成网关前缀的绝对地址，否则相对资源路径会少一级 → 白屏。
      const prefixed = await app.inject({ method: "GET", url: "/app/homepivot/" });
      expect(prefixed.body).toContain('<base href="/app/homepivot/" />');

      // 裸前缀路径重定向到带斜杠版本。
      const redirect = await app.inject({ method: "GET", url: "/app/homepivot" });
      expect(redirect.statusCode).toBe(302);
      expect(redirect.headers.location).toBe("/app/homepivot/");

      // 缺失的 .js 不能再回退成 HTML：浏览器会把 HTML 当 JS 解析 → 整页白屏。
      const missing = await app.inject({ method: "GET", url: "/app/homepivot/assets/missing.js" });
      expect(missing.statusCode).toBe(404);
      expect(missing.headers["content-type"]).toContain("application/json");
    } finally {
      delete process.env.HOMEPIVOT_WEB_DIR;
    }
  });

  it("网关前缀下未命中的接口返回 JSON 404，不回退 index.html", async () => {
    const webDir = mkdtempSync(join(tmpdir(), "homepivot-web-"));
    dirs.push(webDir);
    writeFileSync(join(webDir, "index.html"), "<!doctype html><head><base href=\"./\" /></head><title>家枢 HomePivot</title>");
    process.env.HOMEPIVOT_WEB_DIR = webDir;
    try {
      const { app } = await setup();
      const response = await app.inject({
        method: "POST",
        url: "/app/homepivot/api/v1/not-exist",
        payload: {}
      });
      expect(response.statusCode).toBe(404);
      expect(response.headers["content-type"]).toContain("application/json");
      expect(response.json().error.code).toBe("NOT_FOUND");
    } finally {
      delete process.env.HOMEPIVOT_WEB_DIR;
    }
  });

  it("网关前缀下可以创建首位管理员", async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: "POST",
      url: "/app/homepivot/api/v1/auth/init",
      payload: { username: "admin", password: "homepivot123" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.json().username).toBe("admin");
    expect(response.json().role).toBe("admin");
  });
});

describe("成员账号管理", () => {
  const actorHeaders = {
    "x-trim-username": "alice",
    "x-trim-isadmin": "true"
  };

  function cookieHeaders(response: { cookies: Array<{ name: string; value: string }> }): Record<string, string> {
    const token = response.cookies.find((item) => item.name === "hp_session")?.value;
    return { cookie: `hp_session=${token}` };
  }

  async function createMember(app: Awaited<ReturnType<typeof buildApp>>, username: string, password: string) {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: actorHeaders,
      payload: { username, password, role: "member" }
    });
    expect(response.statusCode).toBe(200);
    return response.json() as { id: string; username: string; role: string };
  }

  async function login(app: Awaited<ReturnType<typeof buildApp>>, username: string, password: string) {
    return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { username, password } });
  }

  it("创建账号、重名拒绝并记录真实操作人", async () => {
    const { app } = await setup();
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: actorHeaders,
      payload: { username: "bob", password: "member123", role: "member" }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().source).toBe("local");
    expect(created.json().disabled).toBe(false);
    expect(created.json().role).toBe("member");

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: actorHeaders,
      payload: { username: "bob", password: "member123", role: "member" }
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe("USERNAME_TAKEN");

    let audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: actorHeaders });
    const createdEvent = audit.json().find((event: { action: string }) => event.action === "user");
    expect(createdEvent.actor).toBe("alice");
    expect(createdEvent.detail).toContain("创建成员账号");

    // HA 设置变更也必须记录真实操作人，而不是硬编码 admin。
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/ha",
      headers: actorHeaders,
      payload: { mode: "mock" }
    });
    expect(saved.statusCode).toBe(200);
    audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: actorHeaders });
    const settingsEvent = audit.json().find((event: { action: string }) => event.action === "settings");
    expect(settingsEvent.actor).toBe("alice");
  });

  it("成员可以修改自己的密码，旧会话随即失效", async () => {
    const { app } = await setup();
    await createMember(app, "bob", "member123");

    const loginResponse = await login(app, "bob", "member123");
    expect(loginResponse.statusCode).toBe(200);
    const session = cookieHeaders(loginResponse);
    const denied = await app.inject({ method: "GET", url: "/api/v1/users", headers: session });
    expect(denied.statusCode).toBe(403);

    const wrong = await app.inject({
      method: "POST",
      url: "/api/v1/auth/password",
      headers: session,
      payload: { currentPassword: "not-the-password", newPassword: "newmember123" }
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe("INVALID_CREDENTIALS");

    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/password",
      headers: session,
      payload: { currentPassword: "member123", newPassword: "newmember123" }
    });
    expect(changed.statusCode).toBe(200);

    const oldSession = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: session });
    expect(oldSession.statusCode).toBe(401);
    expect((await login(app, "bob", "member123")).statusCode).toBe(401);
    expect((await login(app, "bob", "newmember123")).statusCode).toBe(200);
  });

  it("管理员可以改角色、重置密码并停用账号", async () => {
    const { app } = await setup();
    const member = await createMember(app, "carol", "member123");

    const promoted = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${member.id}`,
      headers: actorHeaders,
      payload: { role: "admin" }
    });
    expect(promoted.statusCode).toBe(200);
    expect(promoted.json().role).toBe("admin");
    expect(promoted.json().source).toBe("local");

    const demoted = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${member.id}`,
      headers: actorHeaders,
      payload: { role: "member" }
    });
    expect(demoted.json().role).toBe("member");

    const reset = await app.inject({
      method: "POST",
      url: `/api/v1/users/${member.id}/password`,
      headers: actorHeaders,
      payload: { password: "resetpass123" }
    });
    expect(reset.statusCode).toBe(200);
    expect((await login(app, "carol", "member123")).statusCode).toBe(401);
    const relogin = await login(app, "carol", "resetpass123");
    expect(relogin.statusCode).toBe(200);
    const session = cookieHeaders(relogin);

    const disabled = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${member.id}`,
      headers: actorHeaders,
      payload: { disabled: true }
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().disabled).toBe(true);
    expect((await login(app, "carol", "resetpass123")).statusCode).toBe(401);
    const existingSession = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: session });
    expect(existingSession.statusCode).toBe(401);

    const enabled = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${member.id}`,
      headers: actorHeaders,
      payload: { disabled: false }
    });
    expect(enabled.json().disabled).toBe(false);
    expect((await login(app, "carol", "resetpass123")).statusCode).toBe(200);
  });

  it("不能停用或降级当前登录账号", async () => {
    const { app } = await setup();
    const list = await app.inject({ method: "GET", url: "/api/v1/users", headers: actorHeaders });
    const self = list.json().find((item: { id: string }) => item.id === "gateway:alice");
    expect(self).toBeTruthy();

    const disabled = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${self.id}`,
      headers: actorHeaders,
      payload: { disabled: true }
    });
    expect(disabled.statusCode).toBe(400);
    expect(disabled.json().error.code).toBe("SELF_OPERATION");

    const demoted = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${self.id}`,
      headers: actorHeaders,
      payload: { role: "member" }
    });
    expect(demoted.statusCode).toBe(400);
    // 网关账号的角色始终以 fnOS 身份头为准，这里先命中 GATEWAY_MANAGED。
    expect(demoted.json().error.code).toBe("GATEWAY_MANAGED");
  });

  it("网关身份保持兼容，角色只读、停用后拒绝访问", async () => {
    const { app } = await setup();
    const memberHeaders = { "x-trim-username": "member", "x-trim-isadmin": "false" };
    const first = await app.inject({ method: "GET", url: "/api/v1/entities", headers: memberHeaders });
    expect(first.statusCode).toBe(200);

    const list = await app.inject({ method: "GET", url: "/api/v1/users", headers: actorHeaders });
    const gatewayMember = list.json().find((item: { id: string }) => item.id === "gateway:member");
    expect(gatewayMember.source).toBe("gateway");
    expect(gatewayMember.role).toBe("member");

    const roleChange = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/gateway:member",
      headers: actorHeaders,
      payload: { role: "admin" }
    });
    expect(roleChange.statusCode).toBe(400);
    expect(roleChange.json().error.code).toBe("GATEWAY_MANAGED");

    const disabled = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/gateway:member",
      headers: actorHeaders,
      payload: { disabled: true }
    });
    expect(disabled.statusCode).toBe(200);
    const blocked = await app.inject({ method: "GET", url: "/api/v1/entities", headers: memberHeaders });
    expect(blocked.statusCode).toBe(401);
  });
});
