import { describe, expect, it } from "vitest";
import {
  buildCutaway,
  buildSceneModel,
  defaultCutawayCameraDir,
  scenePalette,
  wallChains,
  wallEndExtensions,
  wallPanelsFor,
  wallVisibleHeights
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
    const model = buildSceneModel(layout);
    expect(model.metersPerPixel).toBeCloseTo(0.01, 6);
    expect(model.unitScale).toBeCloseTo(0.01, 6);
    expect(model.wallHeight).toBeCloseTo(270, 6);
    expect(model.wallThickness).toBeCloseTo(12, 6);
    expect(model.walls).toHaveLength(7);
    expect(model.walls.filter((wall) => wall.kind === "shared")).toHaveLength(1);
    expect(model.cutaway.curbHeight).toBeCloseTo(14, 4);
    expect(model.cutaway.interiorHeight).toBeCloseTo(125, 4);

    const heights = wallVisibleHeights(model.walls, model.cutaway, model.bounds);
    const shared = model.walls.find((wall) => wall.kind === "shared")!;
    expect(heights.get(shared.id)!).toBeLessThanOrEqual(model.cutaway.interiorHeight + 1e-6);
    const far = model.walls.find((wall) => wall.normal.x + wall.normal.y < -0.9)!;
    expect(heights.get(far.id)!).toBeGreaterThan(model.wallHeight * 0.9);
    const near = model.walls.find((wall) => wall.kind === "exterior" && wall.normal.x + wall.normal.y > 0.9)!;
    expect(heights.get(near.id)!).toBeCloseTo(model.cutaway.curbHeight, 4);
    for (const height of heights.values()) {
      expect(height).toBeGreaterThanOrEqual(model.cutaway.curbHeight - 1e-6);
      expect(height).toBeLessThanOrEqual(model.wallHeight + 1e-6);
    }
  });

  it("相机方位翻转后近侧/远侧外墙互换剖切高度", () => {
    const model = buildSceneModel(layout, { cameraDir: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } });
    const heights = wallVisibleHeights(model.walls, model.cutaway, model.bounds);
    const far = model.walls.find((wall) => wall.normal.x + wall.normal.y < -0.9)!;
    expect(heights.get(far.id)!).toBeCloseTo(model.cutaway.curbHeight, 4);
    const near = model.walls.find((wall) => wall.kind === "exterior" && wall.normal.x + wall.normal.y > 0.9)!;
    expect(heights.get(near.id)!).toBeGreaterThan(model.wallHeight * 0.9);
  });

  it("角度扫描：同一条墙线上的墙段高度一致，不留半截墙片", () => {
    const scene = buildSceneModel(layout);
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const radian = (degrees * Math.PI) / 180;
      const heights = wallVisibleHeights(
        scene.walls,
        { ...scene.cutaway, cameraDir: { x: Math.sin(radian), y: Math.cos(radian) } },
        scene.bounds
      );
      for (const chain of wallChains(scene.walls)) {
        const values = chain.walls.map((wall) => heights.get(wall.id)!);
        for (const value of values) {
          expect(value).toBeCloseTo(values[0], 6);
        }
      }
      expect(heights.size).toBe(scene.walls.length);
    }
  });

  it("角度扫描：墙体高度连续，跨临界角不会整高突跳", () => {
    const scene = buildSceneModel(layout);
    const heightsAt = (degrees: number) => {
      const radian = (degrees * Math.PI) / 180;
      return wallVisibleHeights(
        scene.walls,
        { ...scene.cutaway, cameraDir: { x: Math.sin(radian), y: Math.cos(radian) } },
        scene.bounds
      );
    };
    for (let degrees = 0; degrees < 360; degrees += 1) {
      const current = heightsAt(degrees);
      const next = heightsAt(degrees + 1);
      for (const wall of scene.walls) {
        expect(Math.abs((next.get(wall.id) ?? 0) - (current.get(wall.id) ?? 0)))
          .toBeLessThan(scene.wallHeight * 0.1);
      }
    }
  });

  it("墙端只在阳角补半墙厚，共线续接处不补", () => {
    const scene = buildSceneModel(layout);
    const extensions = wallEndExtensions(scene.walls);
    const shared = scene.walls.find((wall) => wall.kind === "shared")!;
    // 共享墙两端都与其他墙成直角相接，两侧都要补。
    expect(extensions.get(shared.id)).toEqual({ start: true, end: true });
    for (const wall of scene.walls) {
      expect(extensions.has(wall.id)).toBe(true);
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
    const model = buildSceneModel({ ...layout, openings: [makeOpening("window", "high-window", sharedId)] });
    const shared = model.walls.find((wall) => wall.kind === "shared" && wall.openings.length > 0);
    expect(shared).toBeDefined();
    const visible = wallVisibleHeights(model.walls, model.cutaway, model.bounds).get(shared!.id)!;
    const panels = wallPanelsFor(shared!, visible);
    expect(panels.every((panel) => panel.z1 <= visible + 1e-6)).toBe(true);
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
    expect(cutaway.curbHeight).toBeCloseTo(4.8, 4);
    expect(cutaway.interiorHeight).toBeCloseTo(36.8, 4);
    expect(cutaway.cameraDir.x).toBeCloseTo(Math.SQRT1_2, 6);
  });
});
