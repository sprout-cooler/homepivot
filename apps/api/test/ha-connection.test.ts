import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, type WsSocket } from "ws";
import { createContext, type AppContext } from "../src/context";

interface FakeHa {
  url: string;
  statesRequests: number;
  failAreas: boolean;
  sockets: WsSocket[];
  close(): Promise<void>;
}

const cleanup: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanup.length > 0) {
    await cleanup.pop()?.();
  }
});

function json(response: import("node:http").ServerResponse, payload: unknown): void {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

async function startFakeHa(failAreas = false): Promise<FakeHa> {
  const sockets: WsSocket[] = [];
  const fake: Omit<FakeHa, "close"> = { url: "", statesRequests: 0, failAreas, sockets };
  const server: Server = createServer((request, response) => {
    if (request.url === "/api/") {
      json(response, { message: "API running" });
      return;
    }
    if (request.url === "/api/config") {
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
        socket.send(JSON.stringify({ type: "auth_ok" }));
        return;
      }
      if (message.type === "subscribe_events") {
        socket.send(JSON.stringify({ id: message.id, success: true, result: null }));
        return;
      }
      if (message.type === "config/area_registry/list") {
        if (fake.failAreas) {
          socket.send(JSON.stringify({ id: message.id, success: false, error: { code: "unauthorized", message: "no" } }));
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
    get failAreas() {
      return fake.failAreas;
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
    context.saveSettings({ url: ha.url, token: "secret-token", mode: "live" });

    const entities = await context.syncEntities();
    expect(entities).toHaveLength(2);
    const rows = context.store.db.prepare("SELECT id, area FROM entities ORDER BY id").all() as Array<{ id: string; area: string | null }>;
    expect(rows).toEqual([
      { id: "fan.b", area: "卧室" },
      { id: "light.a", area: "客厅" }
    ]);

    const report = context.connectionReport();
    expect(report.haVersion).toBe("2025.1.2");
    expect(report.entityCount).toBe(2);
    expect(report.areaCount).toBe(2);
    expect(report.registryAvailable).toBe(true);
    expect(report.lastSyncAt).toBeTruthy();
    expect(report.url).toBe(ha.url);
    expect(JSON.stringify(report)).not.toContain("secret-token");
  });

  it("注册表不可用时同步保持成功，区域为空并记录原因", async () => {
    const ha = await startFakeHa(true);
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: "secret-token", mode: "live" });

    const entities = await context.syncEntities();
    expect(entities).toHaveLength(2);
    expect(entities.every((entity) => entity.area === null)).toBe(true);
    const report = context.connectionReport();
    expect(report.registryAvailable).toBe(false);
    expect(report.registryReason).toContain("注册表命令失败");
    expect(report.entityCount).toBe(2);
    expect(report.areaCount).toBe(0);
  });

  it("HA 重启断线后按退避重连，并在重连后补拉一次全量", async () => {
    const ha = await startFakeHa();
    cleanup.push(() => ha.close());
    const { context } = setupContext();
    context.saveSettings({ url: ha.url, token: "secret-token", mode: "live" });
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
  });
});
