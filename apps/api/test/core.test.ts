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
