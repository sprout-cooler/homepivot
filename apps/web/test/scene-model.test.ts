import { describe, expect, it } from "vitest";
import {
  buildCutaway,
  buildSceneModel,
  defaultCutawayCameraDir,
  scenePalette,
  wallEndExtensions,
  wallPanelsFor,
  wallTopAt,
  wallTopHeights
} from "../src/scene-model";
import { buildLayoutWalls, pointOnWall, type LayoutOpening, type LayoutRoom } from "../../../packages/shared/src/index";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
];

const layout = {
  width: 1000,
  height: 700,
  calibration: { metersPerPixel: 0.01 },
  rooms,
  devices: [
    { entityId: "light.living", x: 220, y: 200 },
    { entityId: "sensor.bedroom", x: 500, y: 160 }
  ],
  openings: [] as LayoutOpening[]
};

const walls = buildLayoutWalls(rooms).walls;

function makeOpening(kind: "door" | "window", id: string, wallId?: string): LayoutOpening {
  const wall = wallId
    ? walls.find((candidate) => candidate.id === wallId) ?? walls[0]
    : walls.find((candidate) => candidate.kind === "exterior" && candidate.normal.x + candidate.normal.y < -0.9) ?? walls[0];
  return {
    id,
    kind,
    wallId: wall.id,
    anchor: pointOnWall(wall, 0.5),
    t: 0.5,
    widthM: kind === "door" ? 0.9 : 1.2,
    heightM: kind === "door" ? 2.1 : 1.2,
    sillM: kind === "door" ? 0 : 0.9,
    hinge: "start",
    swing: "in",
    updatedAt: "2026-12-11T00:00:00.000Z"
  };
}

describe("场景模型", () => {
  it("共享墙去重，米制换算与剖切高度一致", () => {
    const model = buildSceneModel(layout, { cutaway: true });
    expect(model.metersPerPixel).toBeCloseTo(0.01, 6);
    expect(model.unitScale).toBeCloseTo(0.01, 6);
    expect(model.wallHeight).toBeCloseTo(270, 6);
    expect(model.wallThickness).toBeCloseTo(12, 6);
    expect(model.walls).toHaveLength(7);
    const shared = model.walls.filter((wall) => wall.kind === "shared");
    expect(shared).toHaveLength(1);
    // 共享墙与外墙同厚，2D 与 3D 都不再做「内墙更薄」的视觉区分。
    expect(shared[0].thickness).toBeCloseTo(model.wallThickness, 6);
    expect(model.cutaway.curbHeight).toBeCloseTo(14, 4);
    expect(model.cutaway.interiorHeight).toBeCloseTo(125, 4);

    const tops = wallTopHeights(model.walls, model.cutaway, model.bounds);
    const sharedTop = tops.get(shared[0].id)!;
    expect(Math.max(sharedTop.start, sharedTop.end)).toBeLessThanOrEqual(model.cutaway.interiorHeight + 1e-6);
    for (const wall of model.walls) {
      const top = tops.get(wall.id)!;
      expect(Math.min(top.start, top.end)).toBeGreaterThanOrEqual(model.cutaway.curbHeight - 1e-6);
      expect(Math.max(top.start, top.end)).toBeLessThanOrEqual(model.wallHeight + 1e-6);
    }
  });

  it("相机方位翻转后近端矮、远端高，节点高度单调", () => {
    const model = buildSceneModel(layout, { cameraDir: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 }, cutaway: true });
    const tops = wallTopHeights(model.walls, model.cutaway, model.bounds);
    const dx = model.cutaway.cameraDir.x;
    const dy = model.cutaway.cameraDir.y;
    const project = (point: { x: number; y: number }): number => point.x * dx + point.y * dy;
    let nearest = Number.POSITIVE_INFINITY;
    let farthest = Number.NEGATIVE_INFINITY;
    for (const wall of model.walls) {
      const top = tops.get(wall.id)!;
      const nearHeight = project(wall.a) >= project(wall.b) ? top.start : top.end;
      const farHeight = project(wall.a) >= project(wall.b) ? top.end : top.start;
      // 同一段墙上，越靠近相机的一端不高于远端。
      expect(nearHeight).toBeLessThanOrEqual(farHeight + 1e-6);
      nearest = Math.min(nearest, farHeight);
      farthest = Math.max(farthest, farHeight);
    }
    expect(farthest).toBeGreaterThan(model.wallHeight * 0.9);
    expect(nearest).toBeLessThanOrEqual(model.cutaway.interiorHeight + 1e-6);
  });

  it("角度扫描：同一墙线的墙段在共享节点处顶面等高，不留半截墙片", () => {
    const scene = buildSceneModel(layout, { cutaway: true });
    const nodeKey = (point: { x: number; y: number }): string => `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;
    const byNode = new Map<string, typeof scene.walls>();
    for (const wall of scene.walls) {
      for (const point of [wall.a, wall.b]) {
        const key = nodeKey(point);
        const list = byNode.get(key) ?? [];
        list.push(wall);
        byNode.set(key, list);
      }
    }
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const radian = (degrees * Math.PI) / 180;
      const tops = wallTopHeights(
        scene.walls,
        { ...scene.cutaway, cameraDir: { x: Math.sin(radian), y: Math.cos(radian) } },
        scene.bounds
      );
      expect(tops.size).toBe(scene.walls.length);
      for (const [key, list] of byNode) {
        const byKind = new Map<string, number[]>();
        for (const wall of list) {
          const top = tops.get(wall.id)!;
          const height = nodeKey(wall.a) === key ? top.start : top.end;
          const line = `${wall.kind}:${wall.normal.x.toFixed(2)},${wall.normal.y.toFixed(2)}`;
          const values = byKind.get(line) ?? [];
          values.push(height);
          byKind.set(line, values);
        }
        // 同一节点上共线同法向的墙段顶面等高；转角两侧外墙允许差一截（剖切只在正面）。
        for (const values of byKind.values()) {
          for (const value of values) {
            expect(value).toBeCloseTo(values[0], 6);
          }
        }
      }
    }
  });

  it("墙端只在转角 / T 接处补到邻墙远侧面，共线续接与悬空端不补", () => {
    const scene = buildSceneModel(layout);
    const extensions = wallEndExtensions(scene.walls);
    const shared = scene.walls.find((wall) => wall.kind === "shared")!;
    // 共享墙两端都与外墙成直角相接：各补外墙的半厚。
    expect(extensions.get(shared.id)).toEqual({
      start: scene.wallThickness / 2,
      end: scene.wallThickness / 2
    });
    for (const wall of scene.walls) {
      const extension = extensions.get(wall.id)!;
      expect(extension.start).toBeGreaterThanOrEqual(0);
      expect(extension.start).toBeLessThanOrEqual(scene.wallThickness / 2 + 1e-6);
      expect(extension.end).toBeLessThanOrEqual(scene.wallThickness / 2 + 1e-6);
    }
  });

  it("门窗挂到整高外墙后切出窗台与过梁墙板", () => {
    const model = buildSceneModel({
      ...layout,
      openings: [makeOpening("window", "window-1"), makeOpening("door", "door-1")]
    });
    const wall = model.walls.find((candidate) => candidate.openings.length > 0);
    expect(wall).toBeDefined();
    expect(wall?.openings.map((opening) => opening.kind).sort()).toEqual(["door", "window"]);
    const panels = wallPanelsFor(wall!, wall!.height);
    // 洞口左右整高墙板 + 窗台下墙板 + 窗上过梁墙板。
    expect(panels.some((panel) => panel.z0 === 0 && panel.z1 < wall!.height - 1)).toBe(true);
    expect(panels.some((panel) => panel.z0 > 0 && panel.z1 === wall!.height)).toBe(true);
    expect(panels.every((panel) => panel.z1 >= panel.z0)).toBe(true);
  });

  it("剖切后的矮墙按可见高度裁剪墙板，不留下悬空过梁", () => {
    const sharedId = walls.find((wall) => wall.kind === "shared")!.id;
    const model = buildSceneModel(
      { ...layout, openings: [makeOpening("window", "high-window", sharedId)] },
      { cutaway: true }
    );
    const shared = model.walls.find((wall) => wall.kind === "shared" && wall.openings.length > 0);
    expect(shared).toBeDefined();
    const top = wallTopHeights(model.walls, model.cutaway, model.bounds).get(shared!.id)!;
    const panels = wallPanelsFor(shared!, top);
    const ceiling = Math.max(top.start, top.end);
    for (const panel of panels) {
      // 每块墙板两端的顶面都不超过该处的墙顶。
      expect(panel.z1).toBeLessThanOrEqual(wallTopAt(top, shared!, panel.u0) + 1e-6);
      expect(panel.z1End ?? panel.z1).toBeLessThanOrEqual(wallTopAt(top, shared!, panel.u1) + 1e-6);
      expect(panel.z1End ?? panel.z1).toBeLessThanOrEqual(ceiling + 1e-6);
    }
  });

  it("未附着门窗保留 anchor 并进入警告", () => {
    const model = buildSceneModel({
      ...layout,
      openings: [{ ...makeOpening("door", "lost"), wallId: "wall-missing", anchor: { x: 900, y: 600 } }]
    });
    expect(model.unattached).toHaveLength(1);
    expect(model.warnings.some((warning) => warning.includes("未附着"))).toBe(true);
  });

  it("设备按深度排序并输出悬浮高度，房间面积来自标定", () => {
    const model = buildSceneModel(layout);
    expect(model.devices).toHaveLength(2);
    expect(model.devices[0].depth).toBeLessThan(model.devices[1].depth);
    expect(model.devices.every((device) => device.height === model.deviceHeight)).toBe(true);
    expect(model.rooms[0].areaM2).toBeCloseTo(6, 6);
    expect(model.bounds.maxX).toBeGreaterThanOrEqual(600);
  });

  it("未标定时使用名义比例，面积与米制参数为 null", () => {
    const model = buildSceneModel({ ...layout, calibration: null, scale: null });
    expect(model.metersPerPixel).toBeNull();
    expect(model.unitScale).toBeCloseTo(0.02, 6);
    expect(model.rooms.every((room) => room.areaM2 === null)).toBe(true);
    expect(model.cutaway.curbHeight).toBeGreaterThan(0);
    expect(model.cutaway.interiorHeight).toBeLessThan(model.wallHeight);
  });

  it("主题切换只改变配色，不改变几何", () => {
    const dark = buildSceneModel(layout);
    const light = buildSceneModel(layout, { theme: "light" });
    expect(scenePalette("light").background).not.toBe(scenePalette("dark").background);
    expect(light.walls.length).toBe(dark.walls.length);
    expect(light.wallHeight).toBeCloseTo(dark.wallHeight, 6);
    expect(light.palette).toEqual(scenePalette("light"));
  });

  it("剖切参数在未标定时仍按墙高比例回退", () => {
    const cutaway = buildCutaway(80, null, defaultCutawayCameraDir());
    expect(cutaway.enabled).toBe(false);
    expect(cutaway.curbHeight).toBeCloseTo(4.8, 4);
    expect(cutaway.interiorHeight).toBeCloseTo(36.8, 4);
    expect(cutaway.cameraDir.x).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it("默认关闭剖切：所有墙取真实墙高，方位角变化不影响墙顶", () => {
    const model = buildSceneModel(layout);
    expect(model.cutaway.enabled).toBe(false);
    for (const wall of model.walls) {
      expect(wall.top).toEqual({ start: model.wallHeight, end: model.wallHeight });
    }
    const solid = buildSceneModel(layout, { cutaway: true });
    expect(solid.cutaway.enabled).toBe(true);
    expect(solid.walls.some((wall) => wall.top.start < solid.wallHeight - 1)).toBe(true);
  });
});
