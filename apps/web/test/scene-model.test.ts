import { describe, expect, it } from "vitest";
import {
  buildSceneModel,
  scenePalette,
  wallEndExtensions,
  wallPanelsFor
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
  it("共享墙去重，米制换算与真实墙高一致", () => {
    const model = buildSceneModel(layout);
    expect(model.metersPerPixel).toBeCloseTo(0.01, 6);
    expect(model.unitScale).toBeCloseTo(0.01, 6);
    expect(model.wallHeight).toBeCloseTo(270, 6);
    expect(model.wallThickness).toBeCloseTo(12, 6);
    expect(model.walls).toHaveLength(7);
    const shared = model.walls.filter((wall) => wall.kind === "shared");
    expect(shared).toHaveLength(1);
    // 共享墙与外墙同厚，2D 与 3D 都不再做「内墙更薄」的视觉区分。
    expect(shared[0].thickness).toBeCloseTo(model.wallThickness, 6);
    // 所有墙都按真实墙高渲染，没有剖切高度。
    for (const wall of model.walls) {
      expect(wall.height).toBeCloseTo(model.wallHeight, 6);
    }
  });

  it("墙板覆盖整段墙高，墙段高度不随视角变化", () => {
    const model = buildSceneModel(layout);
    for (const wall of model.walls) {
      const panels = wallPanelsFor(wall);
      expect(panels.length).toBeGreaterThan(0);
      for (const panel of panels) {
        expect(panel.z1).toBeCloseTo(wall.height, 6);
        expect(panel.z0).toBeGreaterThanOrEqual(0);
        expect(panel.z1).toBeGreaterThan(panel.z0);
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
    const panels = wallPanelsFor(wall!);
    // 洞口左右整高墙板 + 窗台下墙板 + 窗上过梁墙板。
    expect(panels.some((panel) => panel.z0 === 0 && panel.z1 < wall!.height - 1)).toBe(true);
    expect(panels.some((panel) => panel.z0 > 0 && panel.z1 === wall!.height)).toBe(true);
    for (const panel of panels) {
      expect(panel.z1).toBeLessThanOrEqual(wall!.height + 1e-6);
      expect(panel.z1).toBeGreaterThanOrEqual(panel.z0);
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
    expect(model.devices.every((device) => device.model === null)).toBe(true);
    expect(model.rooms[0].areaM2).toBeCloseTo(6, 6);
    expect(model.bounds.maxX).toBeGreaterThanOrEqual(600);
  });

  it("手动指定的设备模型透传到场景模型", () => {
    const model = buildSceneModel({
      ...layout,
      devices: [
        { entityId: "light.living", x: 220, y: 200, model: "floor-lamp" as const },
        { entityId: "climate.living", x: 260, y: 220 }
      ]
    });
    const byId = new Map(model.devices.map((device) => [device.entityId, device]));
    expect(byId.get("light.living")?.model).toBe("floor-lamp");
    expect(byId.get("climate.living")?.model).toBeNull();
  });

  it("未标定时使用名义比例，面积与米制参数为 null", () => {
    const model = buildSceneModel({ ...layout, calibration: null, scale: null });
    expect(model.metersPerPixel).toBeNull();
    expect(model.unitScale).toBeCloseTo(0.02, 6);
    expect(model.rooms.every((room) => room.areaM2 === null)).toBe(true);
    expect(model.wallHeight).toBeGreaterThan(0);
  });

  it("主题切换只改变配色，不改变几何", () => {
    const dark = buildSceneModel(layout);
    const light = buildSceneModel(layout, { theme: "light" });
    expect(scenePalette("light").background).not.toBe(scenePalette("dark").background);
    expect(light.walls.length).toBe(dark.walls.length);
    expect(light.wallHeight).toBeCloseTo(dark.wallHeight, 6);
    expect(light.palette).toEqual(scenePalette("light"));
  });
});
