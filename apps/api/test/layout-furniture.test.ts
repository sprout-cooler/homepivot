import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-furniture-"));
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

function layoutPayload(features: string[] = ["openings", "furniture"]) {
  return {
    id: "main",
    name: "家具测试户型",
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
    devices: [],
    openings: [],
    furniture: [
      {
        id: "sofa-1",
        kind: "sofa",
        x: 220,
        y: 180,
        widthM: 2.1,
        depthM: 0.9,
        rotation: 90,
        color: "#5C6D76",
        updatedAt: "2026-12-12T00:00:00.000Z"
      }
    ],
    wallHeightM: 2.8,
    wallThicknessM: 0.15,
    layoutFormat: 3,
    features
  };
}

describe("家具保存与备份", () => {
  it("保存并回读家具，layoutFormat 递增到 3", async () => {
    const { app } = await setup();
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload()
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().layoutFormat).toBe(3);
    expect(saved.json().features).toContain("furniture");
    expect(saved.json().furniture).toHaveLength(1);
    expect(saved.json().furniture[0].kind).toBe("sofa");
    expect(saved.json().furniture[0].rotation).toBe(90);
    expect(saved.json().furniture[0].color).toBe("#5c6d76");

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.statusCode).toBe(200);
    expect(read.json().furniture).toHaveLength(1);
    expect(read.json().furniture[0].widthM).toBeCloseTo(2.1, 6);
  });

  it("旧前端缺少 furniture 能力标记时拒绝保存，避免静默丢家具", async () => {
    const { app } = await setup();
    const first = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload()
    });
    expect(first.statusCode).toBe(200);

    const stale = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: { ...layoutPayload(["openings"]), furniture: [] }
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("LAYOUT_FEATURES_MISSING");

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().furniture).toHaveLength(1);
  });

  it("未知家具种类与越界落点被拒绝且不落库", async () => {
    const { app } = await setup();
    const unknown = layoutPayload();
    unknown.furniture = [{ ...unknown.furniture[0], kind: "piano" }];
    const badKind = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: unknown
    });
    expect(badKind.statusCode).toBe(400);
    expect(badKind.json().error.code).toBe("INVALID_LAYOUT");

    const outside = layoutPayload();
    outside.furniture = [{ ...outside.furniture[0], x: 5000 }];
    const badPoint = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: outside
    });
    expect(badPoint.statusCode).toBe(400);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().furniture ?? []).toHaveLength(0);
  });

  it("导出备份包含家具能力，旧 v4 备份仍可导入", async () => {
    const first = await setup();
    await first.app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: layoutPayload()
    });
    const exported = await first.app.inject({
      method: "GET",
      url: "/api/v1/backup",
      headers: adminHeaders
    });
    expect(exported.statusCode).toBe(200);
    const bundle = exported.json();
    expect(bundle.schemaVersion).toBe(5);
    expect(bundle.features).toContain("furniture");
    expect(bundle.data.layouts[0].furniture).toHaveLength(1);

    // 模拟 0.5.1 生成的 v4 备份：没有 furniture 能力标记，也没有 schema 5 门禁。
    const legacy = {
      ...bundle,
      schemaVersion: 4,
      features: bundle.features.filter((feature: string) => feature !== "furniture"),
      data: {
        ...bundle.data,
        layouts: bundle.data.layouts.map((layout: Record<string, unknown>) => {
          const { furniture: _furniture, ...rest } = layout;
          return rest;
        })
      }
    };
    const second = await setup();
    const imported = await second.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: legacy
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().imported.layouts).toBe(1);
    const read = await second.app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().furniture ?? []).toHaveLength(0);
  });
});
