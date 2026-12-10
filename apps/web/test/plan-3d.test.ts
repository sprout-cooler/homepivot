import { describe, expect, it } from "vitest";
import { buildPlan3D, projectPoint } from "../src/plan-3d";

const layout = {
  width: 1000,
  height: 700,
  calibration: { metersPerPixel: 0.05 },
  rooms: [
    { id: "living", name: "客厅", x: 100, y: 120, width: 400, height: 300 },
    { id: "bedroom", name: "卧室", x: 600, y: 80, width: 260, height: 220 }
  ],
  devices: [
    { entityId: "light.living", x: 220, y: 200 },
    { entityId: "sensor.bedroom", x: 700, y: 160 }
  ]
};

describe("3D 户型几何", () => {
  it("轴测投影保持确定性，z 越高屏幕越靠上", () => {
    const floor = projectPoint(10, 20, 0);
    const top = projectPoint(10, 20, 80);
    expect(floor.x).toBeCloseTo(top.x, 6);
    expect(top.y).toBeLessThan(floor.y);
    expect(projectPoint(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it("房间挤出墙体与轮廓，设备悬浮在落点上方", () => {
    const scene = buildPlan3D(layout);
    expect(scene.rooms).toHaveLength(2);
    expect(scene.wallHeight).toBeGreaterThan(0);
    expect(scene.deviceHeight).toBeGreaterThan(scene.wallHeight);
    expect(scene.metersPerPixel).toBeCloseTo(0.05, 6);

    for (const room of scene.rooms) {
      expect(room.walls).toHaveLength(4);
      for (const wall of room.walls) {
        expect(wall.points.split(" ")).toHaveLength(4);
      }
      expect(room.floor.split(" ")).toHaveLength(4);
      expect(room.outline.split(" ")).toHaveLength(4);
    }

    expect(scene.devices).toHaveLength(2);
    for (const device of scene.devices) {
      expect(device.tip.y).toBeLessThan(device.base.y);
      expect(device.haloRadius).toBeGreaterThan(0);
    }
  });

  it("按深度排序房间并计算标定后的面积", () => {
    const scene = buildPlan3D(layout);
    // 客厅 x+y 更小，先绘制；卧室更靠近观察者，后绘制并覆盖客厅。
    expect(scene.rooms[0].id).toBe("living");
    expect(scene.rooms[1].id).toBe("bedroom");
    expect(scene.rooms.find((room) => room.id === "living")?.areaM2).toBeCloseTo(300, 5);
  });

  it("未标定时面积为 null，viewBox 保持有限数值", () => {
    const scene = buildPlan3D({ ...layout, calibration: null, scale: null });
    expect(scene.metersPerPixel).toBeNull();
    expect(scene.rooms.every((room) => room.areaM2 === null)).toBe(true);
    const values = scene.viewBox.split(" ").map(Number);
    expect(values).toHaveLength(4);
    expect(values.every((value) => Number.isFinite(value))).toBe(true);
    expect(values[2]).toBeGreaterThan(0);
    expect(values[3]).toBeGreaterThan(0);
  });

  it("矩形房间挤出 4 面墙，自由形状按顶点数挤出 N 面墙", () => {
    const rectangleScene = buildPlan3D({
      width: 1000,
      height: 700,
      calibration: { metersPerPixel: 0.05 },
      rooms: [{ id: "rect", name: "矩形", x: 100, y: 100, width: 200, height: 150 }],
      devices: []
    });
    expect(rectangleScene.rooms[0].walls).toHaveLength(4);

    const polygonScene = buildPlan3D({
      width: 1000,
      height: 700,
      calibration: { metersPerPixel: 0.05 },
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
    expect(polygonScene.rooms[0].walls).toHaveLength(6);
    expect(polygonScene.rooms[0].areaM2).toBeCloseTo(60000 * 0.05 * 0.05, 5);
    expect(polygonScene.rooms[0].floor.split(" ")).toHaveLength(6);
    expect(polygonScene.rooms[0].outline.split(" ")).toHaveLength(6);
    const values = polygonScene.viewBox.split(" ").map(Number);
    expect(values.every((value) => Number.isFinite(value))).toBe(true);
  });
});
