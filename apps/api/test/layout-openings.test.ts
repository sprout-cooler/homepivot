import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-layout-"));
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

function layoutPayload(features?: string[]) {
  return {
    id: "main",
    name: "门窗测试户型",
    image: null,
    imageOpacity: 0.85,
    imageX: 0,
    imageY: 0,
    imageScale: 1,
    width: 1000,
    height: 700,
    scale: 0.01,
    calibration: null,
    rooms: [
      { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
      { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
    ],
    devices: [{ entityId: "light.living", x: 200, y: 200 }],
    openings: [
      {
        id: "door-1",
        kind: "door",
        wallId: "wall-400,100-400,300",
        anchor: { x: 400, y: 200 },
        t: 0.5,
        widthM: 0.9,
        heightM: 2.1,
        sillM: 0,
        hinge: "start",
        swing: "in",
        updatedAt: "2026-12-11T00:00:00.000Z"
      }
    ],
    wallHeightM: 2.8,
    wallThicknessM: 0.15,
    layoutFormat: 2,
    ...(features ? { features } : {})
  };
}

describe("户型门窗持久化与保存门禁", () => {
  it("保存并回读门窗、墙高与墙厚", async () => {
    const { app } = await setup();
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload(["openings"])
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().wallHeightM).toBeCloseTo(2.8, 6);
    expect(saved.json().wallThicknessM).toBeCloseTo(0.15, 6);
    expect(saved.json().layoutFormat).toBe(2);
    expect(saved.json().features).toContain("openings");
    expect(saved.json().openings).toHaveLength(1);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.statusCode).toBe(200);
    expect(read.json().openings).toHaveLength(1);
    expect(read.json().openings[0].kind).toBe("door");
    expect(read.json().openings[0].widthM).toBeCloseTo(0.9, 6);
  });

  it("旧前端缺少 openings 能力标记时拒绝保存，避免静默丢门窗", async () => {
    const { app } = await setup();
    const first = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload(["openings"])
    });
    expect(first.statusCode).toBe(200);

    const stale = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload()
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("LAYOUT_FEATURES_MISSING");

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().openings).toHaveLength(1);
  });

  it("非法门窗数据被拒绝且不落库", async () => {
    const { app } = await setup();
    const payload = layoutPayload(["openings"]) as Record<string, unknown>;
    payload.openings = [{ ...(layoutPayload(["openings"]).openings[0]), kind: "skylight" }];
    const bad = await app.inject({ method: "PUT", url: "/api/v1/layout", headers: adminHeaders, payload });
    expect(bad.statusCode).toBe(400);

    const duplicated = layoutPayload(["openings"]);
    duplicated.openings = [duplicated.openings[0], { ...duplicated.openings[0] }];
    const duplicate = await app.inject({ method: "PUT", url: "/api/v1/layout", headers: adminHeaders, payload: duplicated });
    expect(duplicate.statusCode).toBe(400);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().openings ?? []).toHaveLength(0);
  });

  it("命令层接受亮度、色温、温度、风速与风向参数并按回读确认", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    await app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      headers: adminHeaders,
      payload: { allowedTargets: ["light.living", "climate.hall", "fan.bedroom"] }
    });

    const light = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "light.living", action: "light.turn_on", params: { brightness_pct: 40, color_temp_kelvin: 3200 } }
    });
    expect(light.json().status).toBe("confirmed");

    const entities = await app.inject({ method: "GET", url: "/api/v1/entities", headers: adminHeaders });
    const lightEntity = (entities.json() as Array<{ id: string; attributes: Record<string, unknown> }>)
      .find((entity) => entity.id === "light.living");
    expect(lightEntity?.attributes.brightness).toBe(102);
    expect(lightEntity?.attributes.color_temp_kelvin).toBe(3200);

    const climate = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "climate.hall", action: "climate.set_swing_mode", params: { swing_mode: "vertical" } }
    });
    expect(climate.json().status).toBe("confirmed");

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "light.living", action: "light.turn_on", params: { brightness_pct: 0 } }
    });
    expect(invalid.json().status).toBe("failed");
    expect(String(invalid.json().detail)).toContain("不能小于 1");
  });
});
