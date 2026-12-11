import { describe, expect, it } from "vitest";
import {
  buildCutaway,
  buildSceneModel,
  defaultCutawayCameraDir,
  scenePalette,
  wallPanelsFor,
  wallVisibleHeight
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

    const shared = model.walls.find((wall) => wall.kind === "shared");
    expect(shared && wallVisibleHeight(shared, model.cutaway)).toBeCloseTo(125, 4);
    const far = model.walls.find((wall) => wall.normal.x + wall.normal.y < -0.9);
    expect(far && wallVisibleHeight(far, model.cutaway)).toBeCloseTo(270, 4);
    const near = model.walls.find((wall) => wall.kind === "exterior" && wall.normal.x + wall.normal.y > 0.9);
    expect(near && wallVisibleHeight(near, model.cutaway)).toBeCloseTo(14, 4);
  });

  it("相机方位翻转后近侧/远侧外墙互换剖切高度", () => {
    const model = buildSceneModel(layout, { cameraDir: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } });
    const far = model.walls.find((wall) => wall.normal.x + wall.normal.y < -0.9);
    expect(far && wallVisibleHeight(far, model.cutaway)).toBeCloseTo(14, 4);
    const near = model.walls.find((wall) => wall.kind === "exterior" && wall.normal.x + wall.normal.y > 0.9);
    expect(near && wallVisibleHeight(near, model.cutaway)).toBeCloseTo(270, 4);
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
    const visible = wallVisibleHeight(shared!, model.cutaway);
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
