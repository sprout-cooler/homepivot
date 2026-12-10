/**
 * 实时通道协议冒烟。
 *
 * 覆盖三件事：
 * 1. 带网关身份头的连接可以建立，并收到 `ready` 帧；
 * 2. 实体状态变化会以 `entity` 事件推送；
 * 3. 未登录连接会被服务端拒绝（4401）。
 *
 * 运行：npm run smoke:ws
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-ignore ws 未随包提供类型声明，但它随 @fastify/websocket 一起安装
import WebSocket from "ws";
import { buildApp } from "../apps/api/src/app";
import { createContext } from "../apps/api/src/context";

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000",
  "content-type": "application/json"
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-smoke-"));
  const context = createContext({
    dataDir,
    gatewayMode: true,
    gatewayPrefix: "/app/homepivot",
    socketPath: ""
  });
  const app = await buildApp(context);
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const failures: string[] = [];

  try {
    const frames: Array<Record<string, unknown>> = [];
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/events`, { headers: adminHeaders });
    socket.on("message", (data) => {
      try {
        frames.push(JSON.parse(String(data)));
      } catch {
        // 非 JSON 帧忽略。
      }
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("实时连接建立超时")), 8000);
      socket.on("open", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });

    await wait(300);
    if (!frames.some((frame) => frame.type === "ready")) {
      failures.push("连接建立后没有收到 ready 帧");
    }

    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await wait(500);

    if (!frames.some((frame) => frame.type === "entity")) {
      failures.push("状态变化没有收到 entity 事件");
    }

    const rejected = await new Promise<number>((resolve) => {
      const anonymous = new WebSocket(`ws://127.0.0.1:${port}/ws/events`);
      anonymous.on("error", () => {
        // 握手被拒绝时的错误事件，忽略即可，等待 close 码。
      });
      anonymous.on("close", (code: number) => resolve(code));
    });
    if (rejected !== 4401) {
      failures.push(`未登录连接期望关闭码 4401，实际 ${rejected}`);
    }

    socket.close();
    await wait(100);

    if (failures.length > 0) {
      console.error("实时通道冒烟失败：");
      for (const failure of failures) {
        console.error(`- ${failure}`);
      }
      process.exitCode = 1;
      return;
    }
    console.log("实时通道冒烟通过：ready 帧、entity 事件、未登录拒绝均符合预期");
  } finally {
    await app.close();
    context.store.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

await main();
