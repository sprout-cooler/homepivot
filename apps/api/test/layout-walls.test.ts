import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateLayoutToWallGraph, type LayoutRoom } from "@homepivot/shared";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-walls-"));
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

const legacyRooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
];

/** 用迁移结果构造一份合法的墙图布局负载。 */
function wallPayload(rooms: LayoutRoom[] = legacyRooms, features: string[] = ["openings", "furniture", "walls"]) {
  const migrated = migrateLayoutToWallGraph(rooms);
  return {
    id: "main",
    name: "墙图测试户型",
    image: null,
    imageOpacity: 0.85,
    imageX: 0,
    imageY: 0,
    imageScale: 1,
    width: 1000,
    height: 700,
    scale: 0.01,
    calibration: null,
    rooms: migrated.rooms,
    devices: [],
    wallNodes: migrated.graph.nodes,
    walls: migrated.graph.walls,
    openings: [],
    furniture: [],
    wallHeightM: 2.7,
    wallThicknessM: 0.12,
    layoutFormat: 4,
    features
  };
}

describe("墙图保存与门禁", () => {
  it("保存墙图并回读，房间轮廓由服务端按墙图回推", async () => {
    const { app } = await setup();
    const payload = wallPayload();
    // 客户端提交的 points 不可信：这里故意写成错误坐标，服务端应按墙图重算。
    payload.rooms = payload.rooms.map((room) => ({
      ...room,
      points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
    }));
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().layoutFormat).toBe(4);
    expect(saved.json().features).toContain("walls");
    expect(saved.json().wallNodes.length).toBeGreaterThan(0);
    expect(saved.json().walls.length).toBe(7);

    const living = saved.json().rooms.find((room: { id: string }) => room.id === "living");
    expect(living.points).toHaveLength(4);
    expect(living.width).toBe(300);
    expect(living.height).toBe(200);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.statusCode).toBe(200);
    expect(read.json().walls).toHaveLength(7);
    expect(read.json().rooms[0].points.length).toBe(4);
  });

  it("旧客户端缺少 walls 能力标记时拒绝保存，避免把共享墙覆盖成各自独立的房间边", async () => {
    const { app } = await setup();
    const first = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: wallPayload()
    });
    expect(first.statusCode).toBe(200);

    const stale = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: wallPayload(legacyRooms, ["openings", "furniture"])
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("LAYOUT_FEATURES_MISSING");

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().walls).toHaveLength(7);
  });

  it("房间重叠与悬空墙节点都会被拒绝且不落库", async () => {
    const { app } = await setup();
    const overlapping = wallPayload([
      { id: "a", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
      { id: "b", name: "卧室", x: 300, y: 150, width: 300, height: 200 }
    ]);
    const overlap = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: overlapping
    });
    expect(overlap.statusCode).toBe(400);
    expect(overlap.json().error.code).toBe("LAYOUT_ROOM_OVERLAP");
    expect(overlap.json().error.message).toContain("重叠");

    const broken = wallPayload();
    broken.walls = broken.walls.slice(1);
    const dangling = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: broken
    });
    expect(dangling.statusCode).toBe(400);
    expect(dangling.json().error.code).toBe("INVALID_LAYOUT");

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().walls ?? []).toHaveLength(0);
  });

  it("只带房间轮廓的旧负载仍可保存（服务端不强制墙图）", async () => {
    const { app } = await setup();
    const legacy = {
      id: "main",
      name: "旧户型",
      image: null,
      imageOpacity: 0.85,
      imageX: 0,
      imageY: 0,
      imageScale: 1,
      width: 1000,
      height: 700,
      scale: null,
      calibration: null,
      rooms: legacyRooms,
      devices: [],
      openings: [],
      furniture: [],
      wallHeightM: 2.7,
      wallThicknessM: 0.12,
      layoutFormat: 3,
      features: ["openings", "furniture"]
    };
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: legacy
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().rooms).toHaveLength(2);
    expect(saved.json().walls ?? []).toHaveLength(0);
  });
});
