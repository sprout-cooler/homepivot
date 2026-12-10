import { describe, expect, it } from "vitest";
import {
  isSimplePolygon,
  normalizePolygon,
  pointInRoom,
  roomAreaSquareMeters,
  roomBounds,
  roomLabelPoint,
  roomOutline,
  unionRectanglesToPolygon,
  unionRoomsToPolygon,
  type LayoutPoint,
  type LayoutRoom
} from "../src/index";

function polygonArea(points: readonly LayoutPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

const L_SHAPE: LayoutPoint[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 50 },
  { x: 50, y: 50 },
  { x: 50, y: 100 },
  { x: 0, y: 100 }
];

const U_SHAPE: LayoutPoint[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 80, y: 100 },
  { x: 80, y: 30 },
  { x: 20, y: 30 },
  { x: 20, y: 100 },
  { x: 0, y: 100 }
];

describe("统一房间几何", () => {
  it("L 形矩形并集得到 6 个顶点，面积不因子块重复计算", () => {
    const polygon = unionRectanglesToPolygon([
      { x: 0, y: 0, width: 100, height: 50 },
      { x: 0, y: 50, width: 50, height: 50 }
    ]);
    expect(polygon).toHaveLength(6);
    expect(polygonArea(polygon)).toBeCloseTo(7500, 6);
    expect(isSimplePolygon(polygon)).toBe(true);
  });

  it("U 形矩形并集得到 8 个顶点且面积为各块之和", () => {
    const polygon = unionRectanglesToPolygon([
      { x: 0, y: 0, width: 100, height: 30 },
      { x: 0, y: 30, width: 20, height: 70 },
      { x: 80, y: 30, width: 20, height: 70 }
    ]);
    expect(polygon).toHaveLength(8);
    expect(polygonArea(polygon)).toBeCloseTo(5800, 6);
  });

  it("重叠矩形并集面积满足容斥不变量", () => {
    const polygon = unionRectanglesToPolygon([
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 50, y: 50, width: 100, height: 100 }
    ]);
    // 10000 + 10000 - 50 * 50 = 17500
    expect(polygonArea(polygon)).toBeCloseTo(17500, 6);
  });

  it("去重复点与共线点后矩形简化为 4 个顶点", () => {
    const normalized = normalizePolygon([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 0, y: 100 }
    ]);
    expect(normalized).toHaveLength(4);
    expect(polygonArea(normalized)).toBeCloseTo(10000, 6);
  });

  it("拒绝自交多边形", () => {
    expect(isSimplePolygon([
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 }
    ])).toBe(false);
    expect(isSimplePolygon(L_SHAPE)).toBe(true);
  });

  it("矩形与多边形面积统一走鞋带公式", () => {
    expect(roomAreaSquareMeters({ width: 100, height: 50 }, 0.1)).toBeCloseTo(50, 6);
    expect(roomAreaSquareMeters({ width: 0, height: 0, points: L_SHAPE }, 0.1)).toBeCloseTo(75, 6);
    expect(roomAreaSquareMeters({ width: 100, height: 50 }, null)).toBeNull();
  });

  it("点是否在房间内同时支持矩形和自由形状", () => {
    const rectangle: LayoutRoom = { id: "r", name: "矩形", x: 0, y: 0, width: 100, height: 50 };
    expect(pointInRoom({ x: 50, y: 25 }, rectangle)).toBe(true);
    expect(pointInRoom({ x: 120, y: 25 }, rectangle)).toBe(false);

    const polygon: LayoutRoom = { id: "l", name: "L", x: 0, y: 0, width: 100, height: 100, points: L_SHAPE };
    expect(pointInRoom({ x: 20, y: 80 }, polygon)).toBe(true);
    expect(pointInRoom({ x: 80, y: 80 }, polygon)).toBe(false);
  });

  it("标签在质心位于多边形外时回退到内部采样点", () => {
    const uRoom: LayoutRoom = { id: "u", name: "U", x: 0, y: 0, width: 100, height: 100, points: U_SHAPE };
    const label = roomLabelPoint(uRoom);
    expect(pointInRoom(label, uRoom)).toBe(true);
    expect(label.y < 30 || label.x < 20 || label.x > 80).toBe(true);

    const rectangle: LayoutRoom = { id: "r", name: "矩形", x: 10, y: 20, width: 100, height: 50 };
    expect(roomLabelPoint(rectangle)).toEqual({ x: 60, y: 45 });
  });

  it("旧矩形数据缺省 points 时按四个角点兼容", () => {
    const rectangle = { x: 10, y: 20, width: 100, height: 50 };
    expect(roomOutline(rectangle)).toEqual([
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 70 },
      { x: 10, y: 70 }
    ]);
    expect(roomBounds(rectangle)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it("自由形状与矩形混合合并时保留并集轮廓", () => {
    const rooms: LayoutRoom[] = [
      { id: "l", name: "L", x: 0, y: 0, width: 100, height: 100, points: L_SHAPE },
      { id: "r", name: "补充", x: 100, y: 0, width: 50, height: 50 }
    ];
    const polygon = unionRoomsToPolygon(rooms);
    expect(isSimplePolygon(polygon)).toBe(true);
    expect(polygonArea(polygon)).toBeCloseTo(10000, 6);
  });
});
