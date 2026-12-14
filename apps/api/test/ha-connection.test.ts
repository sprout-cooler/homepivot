import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, type WsSocket } from "ws";
import { createContext, type AppContext } from "../src/context";

type RegistryMode = "ok" | "unauthorized" | "unknown_command" | "malformed" | "timeout";

interface FakeHaOptions {
  /** 区域注册表命令的返回形态，用来覆盖权限、接口缺失、脏数据与超时。 */
  registry?: RegistryMode;
  /** WebSocket 鉴权是否失败。 */
  wsAuth?: "ok" | "invalid";
  /** `/api/config` 的返回形态。 */
  config?: "ok" | "unauthorized" | "server_error" | "no_version";
  /** 为 true 时 HTTP 接口校验令牌，令牌不是 secret-token 就返回 401。 */
  checkToken?: boolean;
}

interface FakeHa {
  url: string;
  statesRequests: number;
  sockets: WsSocket[];
  close(): Promise<void>;
}

const cleanup: Array<() => Promise<void> | void> = [];
const VALID_TOKEN = "secret-token";

afterEach(async () => {
  while (cleanup.length > 0) {
    await cleanup.pop()?.();
  }
});

function json(response: import("node:http").ServerResponse, payload: unknown): void {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

async function startFakeHa(options: FakeHaOptions = {}): Promise<FakeHa> {
  const registry = options.registry ?? "ok";
  const config = options.config ?? "ok";
  const sockets: WsSocket[] = [];
  const fake: Omit<FakeHa, "close"> = { url: "", statesRequests: 0, sockets };
  const server: Server = createServer((request, response) => {
    const authorized = request.headers.authorization === `Bearer ${VALID_TOKEN}`;
    if (options.checkToken && !authorized) {
      response.writeHead(401).end();
      return;
    }
    if (request.url === "/api/") {
      json(response, { message: "API running" });
      return;
    }
    if (request.url === "/api/config") {
      if (config === "unauthorized") {
        response.writeHead(401).end();
        return;
      }
      if (config === "server_error") {
        response.writeHead(500).end();
        return;
      }
      if (config === "no_version") {
        json(response, { location_name: "Home" });
        return;
      }
      json(response, { version: "2025.1.2" });
      return;
    }
    if (request.url === "/api/states") {
      fake.statesRequests += 1;
      json(response, [
        {
          entity_id: "light.a",
          state: "on",
          attributes: { friendly_name: "客厅主灯" },
          last_updated: "2026-01-01T00:00:00.000Z"
        },
        {
          entity_id: "fan.b",
          state: "off",
          attributes: { friendly_name: "卧室风扇" },
          last_updated: "2026-01-01T00:00:00.000Z"
        }
      ]);
      return;
    }
    response.writeHead(404).end();
  });

  const wss = new WebSocketServer({ server, path: "/api/websocket" });
  wss.on("connection", (socket) => {
    sockets.push(socket);
    socket.on("message", (raw) => {
      const message = JSON.parse(String(raw)) as { id?: number; type?: string };
      if (message.type === "auth") {
        if (options.wsAuth === "invalid") {
          socket.send(JSON.stringify({ type: "auth_invalid", message: "Invalid access token or password" }));
          return;
        }
        socket.send(JSON.stringify({ type: "auth_ok" }));
        return;
      }
      if (message.type === "subscribe_events") {
        socket.send(JSON.stringify({ id: message.id, success: true, result: null }));
        return;
      }
      if (!message.type?.startsWith("config/") || registry === "timeout") {
        return;
      }
      if (registry === "unauthorized") {
        socket.send(JSON.stringify({ id: message.id, success: false, error: { code: "unauthorized", message: "Unauthorized" } }));
        return;
      }
      if (registry === "unknown_command") {
        socket.send(JSON.stringify({ id: message.id, success: false, error: { code: "unknown_command", message: "Unknown command." } }));
        return;
      }
      if (message.type === "config/area_registry/list") {
        if (registry === "malformed") {
          socket.send(JSON.stringify({ id: message.id, success: true, result: { areas: [] } }));
          return;
        }
        socket.send(JSON.stringify({
          id: message.id,
          success: true,
          result: [
            { area_id: "living", name: "客厅" },
            { area_id: "bedroom", name: "卧室" }
          ]
        }));
        return;
      }
      if (message.type === "config/device_registry/list") {
        socket.send(JSON.stringify({
          id: message.id,
          success: true,
          result: [
            { id: "dev-1", area_id: "living" },
            { id: "dev-2", area_id: "bedroom" }
          ]
        }));
        return;
      }
      if (message.type === "config/entity_registry/list") {
        socket.send(JSON.stringify({
          id: message.id,
          success: true,
          result: [
            { entity_id: "light.a", device_id: "dev-1" },
            { entity_id: "fan.b", device_id: "dev-2" }
          ]
        }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  fake.url = `http://127.0.0.1:${port}`;

  return {
    url: fake.url,
    sockets,
    get statesRequests() {
      return fake.statesRequests;
    },
    async close() {
      for (const socket of sockets) {
        try {
          socket.terminate();
        } catch {
          // 已关闭
        }
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}

function setupContext(): { context: AppContext; dataDir: string } {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-live-"));
  const context = createContext({
    dataDir,
    gatewayMode: true,
    gatewayPrefix: "",
    socketPath: "",
    haClientOptions: { retryBaseMs: 40, retryMaxMs: 80, registryTimeoutMs: 800 }
  });
  cleanup.push(() => {
    context.ha.stopWebSocket();
    context.store.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return { context, dataDir };
}

async function waitFor(condition: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`等待超时：${label}`);
}

describe("真实 HA 区域解析与自检", () => {
  it("从注册表解析实体区域，并把版本、实体数与区域数写入自检报告", async () => {
    const ha = await startFakeHa();
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    const entities = await context.syncEntities();
    expect(entities).toHaveLength(2);
    const rows = context.store.db.prepare("SELECT id, area FROM entities ORDER BY id").all() as Array<{ id: string; area: string | null }>;
    expect(rows).toEqual([
      { id: "fan.b", area: "卧室" },
      { id: "light.a", area: "客厅" }
    ]);

    const report = context.connectionReport();
    expect(report.haVersion).toBe("2025.1.2");
    expect(report.haVersionReason).toBeNull();
    expect(report.entityCount).toBe(2);
    expect(report.areaCount).toBe(2);
    expect(report.registryAvailable).toBe(true);
    expect(report.registryReason).toBeNull();
    expect(report.lastSyncAt).toBeTruthy();
    expect(report.probedAt).toBeTruthy();
    expect(report.url).toBe(ha.url);
    expect(JSON.stringify(report)).not.toContain(VALID_TOKEN);
  });

  it("尚未同步或自检时给出可读的未检测原因，而不是 null", () => {
    const { context } = setupContext();
    const report = context.connectionReport();
    expect(report.probedAt).toBeNull();
    expect(report.registryReason).toContain("尚未执行同步或自检");
    expect(report.haVersionReason).toContain("尚未读取 HA 版本");

    // 旧版本落盘的空原因也要被归一化，避免面板再次出现“未知原因”。
    context.store.setSetting("haStatus", {
      lastSyncAt: null,
      probedAt: null,
      entityCount: 294,
      areaCount: 0,
      registryAvailable: false,
      registryReason: null,
      haVersion: null,
      haVersionReason: null,
      lastError: null
    });
    const legacy = context.connectionReport();
    expect(legacy.registryReason).toContain("尚未执行同步或自检");
    expect(legacy.haVersionReason).toContain("尚未读取 HA 版本");
  });

  it("自检在 live 模式下完成全量同步，区域与 HA 版本不再为空", async () => {
    const ha = await startFakeHa();
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    const report = await context.runSelfCheck("admin");
    expect(report.ok).toBe(true);
    expect(report.registryAvailable).toBe(true);
    expect(report.areaCount).toBe(2);
    expect(report.haVersion).toBe("2025.1.2");
    expect(report.lastSyncAt).toBeTruthy();
    expect(report.probedAt).toBeTruthy();
    expect(ha.statesRequests).toBeGreaterThanOrEqual(1);
    const areaRows = context.store.db.prepare("SELECT COUNT(*) AS count FROM entities WHERE area IS NOT NULL").get() as { count: number };
    expect(Number(areaRows.count)).toBe(2);
  });

  it("注册表命令被拒绝时给出令牌权限提示，而不是未知原因", async () => {
    const ha = await startFakeHa({ registry: "unauthorized" });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    const entities = await context.syncEntities();
    expect(entities).toHaveLength(2);
    expect(entities.every((entity) => entity.area === null)).toBe(true);
    const report = context.connectionReport();
    expect(report.registryAvailable).toBe(false);
    expect(report.registryReason).toContain("管理员长期访问令牌");
    expect(report.registryReason).not.toContain("未知");
    expect(report.entityCount).toBe(2);
    expect(report.areaCount).toBe(0);
  });

  it("注册表接口缺失时提示 HA 版本不支持该接口", async () => {
    const ha = await startFakeHa({ registry: "unknown_command" });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    await context.syncEntities();
    expect(context.connectionReport().registryReason).toContain("不支持该注册表接口");
  });

  it("注册表返回非数组时记录格式异常", async () => {
    const ha = await startFakeHa({ registry: "malformed" });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    await context.syncEntities();
    const report = context.connectionReport();
    expect(report.registryAvailable).toBe(false);
    expect(report.registryReason).toContain("区域注册表返回格式异常");
  });

  it("注册表读取超时时给出已完成进度", async () => {
    const ha = await startFakeHa({ registry: "timeout" });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    await context.syncEntities();
    const report = context.connectionReport();
    expect(report.registryAvailable).toBe(false);
    expect(report.registryReason).toContain("超时");
    expect(report.registryReason).toContain("0/3");
  });

  it("HA 版本接口 401 时保留可读原因，实体同步仍成功", async () => {
    const ha = await startFakeHa({ config: "unauthorized" });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });

    const entities = await context.syncEntities();
    expect(entities).toHaveLength(2);
    const report = context.connectionReport();
    expect(report.haVersion).toBeNull();
    expect(report.haVersionReason).toContain("HTTP 401");
    expect(report.registryAvailable).toBe(true);
  });

  it("HA 版本接口 500 与缺字段时分别给出原因", async () => {
    const failing = await startFakeHa({ config: "server_error" });
    cleanup.push(() => failing.close());
    const first = setupContext();
    first.context.saveSettings({ url: failing.url, token: VALID_TOKEN, mode: "live" });
    await first.context.syncEntities();
    expect(first.context.connectionReport().haVersionReason).toContain("HTTP 500");

    const missing = await startFakeHa({ config: "no_version" });
    cleanup.push(() => missing.close());
    const second = setupContext();
    second.context.saveSettings({ url: missing.url, token: VALID_TOKEN, mode: "live" });
    await second.context.syncEntities();
    expect(second.context.connectionReport().haVersionReason).toContain("未返回 version 字段");
  });

  it("令牌无效时自检失败，并同时给出鉴权与版本原因", async () => {
    const ha = await startFakeHa({ wsAuth: "invalid", checkToken: true });
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: "bad-token", mode: "live" });

    const report = await context.runSelfCheck("admin");
    expect(report.ok).toBe(false);
    expect(report.lastError?.scope).toBe("self-check");
    expect(report.lastError?.message).toContain("HTTP 401");
    expect(report.registryReason).toContain("注册表鉴权失败");
    expect(report.haVersionReason).toContain("HTTP 401");
    expect(JSON.stringify(report)).not.toContain("bad-token");
  });

  it("HA 重启断线后按退避重连，并在重连后补拉一次全量", async () => {
    const ha = await startFakeHa();
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: VALID_TOKEN, mode: "live" });
    await context.syncEntities();
    expect(ha.statesRequests).toBe(1);

    await waitFor(() => context.ha.socketState().status === "connected", "实时通道初次连接");
    const firstSyncAt = context.connectionReport().lastSyncAt;

    for (const socket of ha.sockets) {
      try {
        socket.close();
      } catch {
        // 已关闭
      }
    }

    await waitFor(() => ha.statesRequests >= 2, "重连后的全量补齐");
    await waitFor(() => context.ha.socketState().status === "connected", "重连成功");
    const report = context.connectionReport();
    expect(report.lastSyncAt).toBeTruthy();
    expect(report.lastSyncAt).not.toBe(firstSyncAt);
    expect(report.areaCount).toBe(2);
  });

  it("自检接口在模拟模式返回成功与区域数", async () => {
    const { context } = setupContext();
    await context.syncEntities();
    const report = await context.runSelfCheck("admin");
    expect(report.ok).toBe(true);
    expect(report.areaCount).toBe(3);
    expect(report.entityCount).toBe(4);
    expect(report.haVersion).toBe("mock");
    expect(report.haVersionReason).toBeNull();
    expect(report.probedAt).toBeTruthy();
  });
});
