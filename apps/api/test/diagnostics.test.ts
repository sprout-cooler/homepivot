import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";
import { redactText, redactValue, StructuredLogger } from "../src/logger";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-diag-"));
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
    const instance = instances.pop() as (typeof instances)[number];
    await instance.app.close();
    instance.context.ha.stopWebSocket();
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

describe("结构化日志脱敏与滚动", () => {
  it("文本与对象里的令牌、密码、Authorization 一律替换", () => {
    expect(redactText("Authorization: Bearer abc.def.ghi")).toBe("Authorization: ***");
    expect(redactText("Bearer abcdef")).toBe("Bearer ***");
    expect(redactText('{"access_token":"abc","name":"ok"}')).toContain('"access_token":"***"');
    expect(redactValue({
      token: "abc",
      nested: { apiKey: "key", password: "pw" },
      list: [{ authorization: "Bearer x", safe: "keep" }]
    })).toEqual({
      token: "***",
      nested: { apiKey: "***", password: "***" },
      list: [{ authorization: "***", safe: "keep" }]
    });
  });

  it("按 JSON 行写入并在超限后滚动保留旧文件", () => {
    const dir = mkdtempSync(join(tmpdir(), "homepivot-log-"));
    dirs.push(dir);
    const logger = new StructuredLogger({ dir, maxBytes: 260, maxFiles: 3 });
    for (let index = 0; index < 12; index += 1) {
      logger.info("sync", `第 ${index} 次同步完成，实体数量稳定`, { token: "should-not-leak" });
    }
    const files = readdirSync(dir).sort();
    expect(files).toContain("homepivot.log");
    expect(files).toContain("homepivot.log.1");
    const lines = readFileSync(join(dir, "homepivot.log"), "utf8").trim().split("\n");
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const entry = JSON.parse(line) as { level: string; meta?: { token?: string } };
      expect(entry.level).toBe("info");
      expect(entry.meta?.token).toBe("***");
    }
    expect(readFileSync(join(dir, "homepivot.log"), "utf8")).not.toContain("should-not-leak");
    expect(logger.snapshot().files.length).toBeGreaterThan(0);
    logger.error("sync", "同步失败", { reason: "timeout" });
    expect(logger.recentErrors(5)[0].message).toBe("同步失败");
  });
});

describe("连接自检与诊断导出", () => {
  it("自检接口返回版本、实体数、区域数、实时通道与最近错误", async () => {
    const { context, app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    const status = await app.inject({ method: "GET", url: "/api/v1/settings/ha/status", headers: adminHeaders });
    expect(status.statusCode).toBe(200);
    const body = status.json();
    expect(body).toMatchObject({
      appVersion: expect.any(String),
      mode: "mock",
      configured: false,
      entityCount: 4,
      areaCount: 3,
      haVersion: "mock",
      registryAvailable: true
    });
    expect(body.socket.status).toBeTruthy();
    expect(body.lastError).toBeNull();

    const check = await app.inject({ method: "POST", url: "/api/v1/settings/ha/self-check", headers: adminHeaders });
    expect(check.statusCode).toBe(200);
    expect(check.json().ok).toBe(true);
    expect(check.json().areaCount).toBe(3);

    context.recordHaError("sync", new Error("连接被拒绝"));
    const afterError = await app.inject({ method: "GET", url: "/api/v1/settings/ha/status", headers: adminHeaders });
    expect(afterError.json().lastError).toMatchObject({ scope: "sync", message: "连接被拒绝" });
  });

  it("诊断包包含版本、schemaVersion、迁移台账与 HA 报告，且不含敏感值", async () => {
    const { context, app } = await setup();
    context.saveSettings({ url: "http://homeassistant.local:8123", token: "top-secret-token", mode: "mock" });
    context.logger.error("sync", "模拟错误", { access_token: "top-secret-token" });
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });

    const response = await app.inject({ method: "GET", url: "/api/v1/diagnostics", headers: adminHeaders });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-disposition"]).toContain("homepivot-diagnostics-");
    const body = response.json();
    expect(body.format).toBe("homepivot-diagnostics");
    expect(body.app.version).toBeTruthy();
    expect(body.database.schemaVersion).toBe(5);
    expect(body.database.migrations.length).toBeGreaterThanOrEqual(5);
    expect(body.ha).toMatchObject({ mode: "mock", entityCount: 4, areaCount: 3 });
    expect(body.ha.url).toBe("http://homeassistant.local:8123");
    expect(body.counts.entities).toBe(4);
    expect(body.errors.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("top-secret-token");
    expect(serialized).not.toContain("\"token\":\"");

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    expect(audit.json().some((event: { action: string }) => event.action === "diagnostics")).toBe(true);
  });

  it("成员不能读取自检与诊断导出", async () => {
    const { app } = await setup();
    const memberHeaders = { "x-trim-username": "member", "x-trim-isadmin": "false" };
    expect((await app.inject({ method: "GET", url: "/api/v1/settings/ha/status", headers: memberHeaders })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/v1/diagnostics", headers: memberHeaders })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/v1/settings/ha/self-check", headers: memberHeaders })).statusCode).toBe(403);
  });

  it("日志目录落在数据目录内，启动后即可导出", async () => {
    const { context, app } = await setup();
    context.logger.info("boot", "test");
    const response = await app.inject({ method: "GET", url: "/api/v1/diagnostics", headers: adminHeaders });
    const body = response.json();
    expect(existsSync(body.logs.file)).toBe(true);
    expect(existsSync(join(context.options.dataDir, "logs"))).toBe(true);
  });
});
