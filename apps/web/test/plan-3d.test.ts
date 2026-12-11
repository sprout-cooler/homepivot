import { describe, expect, it } from "vitest";
import { buildPlan3D, projectPoint } from "../src/plan-3d";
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

// 剖切后靠近相机的外墙与内墙会被削低，门窗洞口用背向相机的整高外墙验证。
const farWall = buildLayoutWalls(rooms).walls.find(
  (wall) => wall.kind === "exterior" && wall.normal.x + wall.normal.y < -0.9
);

function opening(kind: "door" | "window", id: string): LayoutOpening {
  const wall = farWall;
  if (!wall) {
    throw new Error("缺少背向相机的整高外墙");
  }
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

describe("3D 户型几何", () => {
  it("轴测投影保持确定性，z 越高屏幕越靠上", () => {
    const floor = projectPoint(10, 20, 0);
    const top = projectPoint(10, 20, 80);
    expect(floor.x).toBeCloseTo(top.x, 6);
    expect(top.y).toBeLessThan(floor.y);
    expect(projectPoint(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it("共享墙只生成一次，面片按深度升序排列", () => {
    const scene = buildPlan3D(layout);
    // 两个相邻矩形去重后 7 段墙，每段两个侧面 + 一个顶面。
    const wallFaces = scene.faces.filter((face) => face.className.startsWith("room-3d-wall ") || face.className === "room-3d-wall-top");
    expect(wallFaces).toHaveLength(7 * 3);
    for (let index = 1; index < scene.faces.length; index += 1) {
      expect(scene.faces[index].depth).toBeGreaterThanOrEqual(scene.faces[index - 1].depth - 1e-9);
    }
    expect(scene.rooms).toHaveLength(2);
    expect(scene.faces.filter((face) => face.className === "room-3d-floor")).toHaveLength(2);
    expect(scene.wallHeight).toBeCloseTo(270, 6);
    expect(scene.wallThickness).toBeCloseTo(12, 6);
    expect(scene.devices).toHaveLength(2);
    for (const device of scene.devices) {
      expect(device.tip.y).toBeLessThan(device.base.y);
      expect(device.hitRadius).toBeGreaterThan(device.haloRadius);
    }
  });

  it("设备密集时标签错位，放不下则降级为悬停显示", () => {
    const stack = Array.from({ length: 8 }, (_, index) => ({
      entityId: `light.${index}`,
      x: 200 + index,
      y: 200 + index
    }));
    const dense = buildPlan3D({ ...layout, devices: stack });
    expect(dense.devices).toHaveLength(8);
    // 同一位置堆叠超出错位槽位后，剩余设备降级为悬停显示。
    expect(dense.denseLabels).toBeGreaterThan(0);
    expect(dense.denseLabels).toBeLessThan(8);
    expect(dense.devices.filter((device) => device.labelMode === "hover")).toHaveLength(dense.denseLabels);
    // 常驻标签使用左右交错 + 错行，同一位置不会出现两个完全重合的标签位置。
    const always = dense.devices.filter((device) => device.labelMode === "always");
    const positions = new Set(always.map((device) => `${device.label.x.toFixed(1)}:${device.label.y.toFixed(1)}`));
    expect(positions.size).toBe(always.length);
    expect(always.some((device) => device.labelSide === "left")).toBe(true);
    expect(always.some((device) => device.labelSide === "right")).toBe(true);
  });

  it("稀疏布局的标签全部常驻，不被误降级", () => {
    const scene = buildPlan3D(layout);
    expect(scene.denseLabels).toBe(0);
    expect(scene.devices.every((device) => device.labelMode === "always")).toBe(true);
  });

  it("设备按深度升序排列，命中区重叠时更近的设备渲染在后、优先命中", () => {
    const scene = buildPlan3D(layout);
    const depths = scene.devices.map((device) => device.depth);
    expect(depths).toEqual([...depths].sort((left, right) => left - right));
    expect(scene.devices[0].depth).toBeLessThan(scene.devices[1].depth);
  });

  it("门窗在墙上切出洞口，门板与玻璃面单独成面", () => {
    const scene = buildPlan3D({
      ...layout,
      openings: [opening("door", "door-1"), opening("window", "window-1")]
    });
    expect(scene.faces.some((face) => face.className === "opening-3d-door")).toBe(true);
    expect(scene.faces.some((face) => face.className === "opening-3d-glass")).toBe(true);
    expect(scene.faces.some((face) => face.className === "opening-3d-frame")).toBe(true);
    // 窗台下方与过梁上方保留墙板。
    expect(scene.faces.some((face) => face.className === "room-3d-wall-sill")).toBe(true);
    expect(scene.faces.some((face) => face.className === "room-3d-wall-top")).toBe(true);
    expect(scene.unattached).toHaveLength(0);
  });

  it("未附着门窗进入警告与提示标记", () => {
    const scene = buildPlan3D({
      ...layout,
      openings: [{ ...opening("door", "door-lost"), wallId: "wall-missing", anchor: { x: 900, y: 600 } }]
    });
    expect(scene.unattached).toHaveLength(1);
    expect(scene.warnings.some((warning) => warning.includes("未附着"))).toBe(true);
  });

  it("房间重叠时输出警告而不是强行生成穿模墙体", () => {
    const scene = buildPlan3D({
      width: 1000,
      height: 700,
      rooms: [
        { id: "a", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
        { id: "b", name: "卧室", x: 300, y: 150, width: 300, height: 200 }
      ],
      devices: []
    });
    expect(scene.overlaps).toHaveLength(1);
    expect(scene.warnings.some((warning) => warning.includes("重叠"))).toBe(true);
  });

  it("未标定时回退到像素展示尺寸，面积与米制参数为 null", () => {
    const scene = buildPlan3D({ ...layout, calibration: null, scale: null, wallHeightM: 2.8 });
    expect(scene.metersPerPixel).toBeNull();
    expect(scene.rooms.every((room) => room.areaM2 === null)).toBe(true);
    expect(scene.wallHeight).toBeGreaterThanOrEqual(40);
    expect(scene.wallHeight).toBeLessThanOrEqual(90);
    const values = scene.viewBox.split(" ").map(Number);
    expect(values).toHaveLength(4);
    expect(values.every((value) => Number.isFinite(value))).toBe(true);
    expect(values[2]).toBeGreaterThan(0);
    expect(values[3]).toBeGreaterThan(0);
  });

  it("自由形状按全部顶点生成墙面", () => {
    const scene = buildPlan3D({
      width: 1000,
      height: 700,
      calibration: { metersPerPixel: 0.01 },
      rooms: [{
        id: "l",
        name: "L 形",
        x: 100,
        y: 100,
        width: 300,
        height: 300,
        points: [
          { x: 100, y: 100 },
          { x: 400, y: 100 },
          { x: 400, y: 200 },
          { x: 250, y: 200 },
          { x: 250, y: 400 },
          { x: 100, y: 400 }
        ]
      }],
      devices: []
    });
    const wallFaces = scene.faces.filter((face) => face.className.startsWith("room-3d-wall "));
    expect(wallFaces).toHaveLength(6 * 2);
    expect(scene.rooms[0].areaM2).toBeCloseTo(60000 * 0.01 * 0.01, 5);
  });
});
