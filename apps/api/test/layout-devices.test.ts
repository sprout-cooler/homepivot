import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-devices-"));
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

function layoutPayload(devices: Array<{ entityId: string; x: number; y: number }>) {
  return {
    id: "main",
    name: "设备落点测试户型",
    image: null,
    imageOpacity: 0.85,
    imageX: 0,
    imageY: 0,
    imageScale: 1,
    width: 1000,
    height: 700,
    scale: 0.01,
    calibration: null,
    rooms: [{ id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 }],
    devices,
    openings: [],
    furniture: [],
    wallHeightM: 2.7,
    wallThicknessM: 0.12,
    layoutFormat: 3,
    features: ["openings", "furniture"]
  };
}

describe("设备落点删除", () => {
  it("删除设备后保存，回读只剩保留的落点并写入审计", async () => {
    const { app } = await setup();
    const first = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload([
        { entityId: "light.living", x: 220, y: 180 },
        { entityId: "sensor.door", x: 180, y: 240 }
      ])
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().devices).toHaveLength(2);

    const removed = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload([{ entityId: "light.living", x: 220, y: 180 }])
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().devices.map((device: { entityId: string }) => device.entityId)).toEqual(["light.living"]);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.statusCode).toBe(200);
    expect(read.json().devices).toHaveLength(1);
    expect(read.json().devices[0].entityId).toBe("light.living");

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    const details = audit.json().map((row: { detail: string }) => row.detail);
    expect(details.some((detail: string) => detail.includes("移除设备落点") && detail.includes("sensor.door"))).toBe(true);
  });

  it("只调整落点坐标不写入删除审计", async () => {
    const { app } = await setup();
    await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload([{ entityId: "light.living", x: 220, y: 180 }])
    });
    const moved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload([{ entityId: "light.living", x: 260, y: 200 }])
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json().devices[0]).toMatchObject({ entityId: "light.living", x: 260, y: 200 });

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    const layoutRows = audit.json().filter((row: { action: string }) => row.action === "layout");
    expect(layoutRows.every((row: { detail: string }) => !row.detail.includes("移除设备落点"))).toBe(true);
  });
});
