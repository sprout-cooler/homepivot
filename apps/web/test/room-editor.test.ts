import { describe, expect, it } from "vitest";
import {
  closestPointOnPolygonEdge,
  deletePolygonVertex,
  fitRoomRect,
  insertPolygonVertex,
  MIN_ROOM_SIZE,
  movePolygonVertex,
  moveRoom,
  resizeRoom,
  snapVertex
} from "../src/room-editor";

const bounds = { width: 1000, height: 700 };
const room = { x: 100, y: 100, width: 200, height: 150 };

describe("房间拖动与缩放几何", () => {
  it("拖动只平移，并夹在画布内", () => {
    expect(moveRoom(room, bounds, 50, -30)).toEqual({ x: 150, y: 70, width: 200, height: 150 });

    const clamped = moveRoom(room, bounds, -500, 1000);
    expect(clamped).toEqual({ x: 0, y: 550, width: 200, height: 150 });
  });

  it("右下角缩放向右下扩大，不超过画布边界", () => {
    const enlarged = resizeRoom(room, "se", bounds, 100, 80);
    expect(enlarged).toEqual({ x: 100, y: 100, width: 300, height: 230 });

    const clamped = resizeRoom(room, "se", bounds, 100000, 100000);
    expect(clamped).toEqual({ x: 100, y: 100, width: 900, height: 600 });
  });

  it("左上角缩放时右下角固定，且不突破最小尺寸", () => {
    const enlarged = resizeRoom(room, "nw", bounds, -200, -100);
    expect(enlarged).toEqual({ x: 0, y: 0, width: 300, height: 250 });

    const shrunk = resizeRoom(room, "nw", bounds, 1000, 1000);
    expect(shrunk.width).toBe(MIN_ROOM_SIZE);
    expect(shrunk.height).toBe(MIN_ROOM_SIZE);
    expect(shrunk.x).toBe(300 - MIN_ROOM_SIZE);
    expect(shrunk.y).toBe(250 - MIN_ROOM_SIZE);
  });

  it("右上与左下角缩放各自固定对角", () => {
    const ne = resizeRoom(room, "ne", bounds, 50, -40);
    expect(ne).toEqual({ x: 100, y: 60, width: 250, height: 190 });
    expect(ne.x + ne.width).toBe(350);

    const sw = resizeRoom(room, "sw", bounds, -40, 50);
    expect(sw).toEqual({ x: 60, y: 100, width: 240, height: 200 });
    expect(sw.y + sw.height).toBe(300);
  });

  it("适配画布会把越界矩形收回并补足最小尺寸", () => {
    const fitted = fitRoomRect({ x: -100, y: 900, width: 20, height: 10 }, bounds);
    expect(fitted.width).toBe(MIN_ROOM_SIZE);
    expect(fitted.height).toBe(MIN_ROOM_SIZE);
    expect(fitted.x).toBe(0);
    expect(fitted.y).toBe(bounds.height - MIN_ROOM_SIZE);
  });
});

const polygon = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 200 },
  { x: 200, y: 200 },
  { x: 200, y: 300 },
  { x: 100, y: 300 }
];

describe("多边形顶点编辑", () => {
  it("吸附网格并在容差内与相邻顶点对齐", () => {
    const aligned = [
      { x: 105, y: 50 },
      { x: 300, y: 50 },
      { x: 300, y: 200 },
      { x: 105, y: 200 }
    ];
    expect(snapVertex(aligned, 0, { x: 112, y: 54 }, {
      bounds,
      gridSize: 10,
      alignThreshold: 6
    })).toEqual({ x: 105, y: 50 });
  });

  it("合法移动更新顶点并保持简单多边形", () => {
    const result = movePolygonVertex(polygon, 3, { x: 250, y: 220 }, { bounds });
    expect(result.error).toBeNull();
    expect(result.points[3]).toEqual({ x: 250, y: 220 });
  });

  it("拖动导致自交时回退到上一个合法位置", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 }
    ];
    const result = movePolygonVertex(square, 2, { x: -10, y: 10 }, { bounds });
    expect(result.error).toContain("自交");
    expect(result.points).toEqual(square);
  });

  it("违反最小边长时拒绝移动", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 }
    ];
    const result = movePolygonVertex(square, 0, { x: 0, y: 90 }, { bounds });
    expect(result.error).toContain("间距");
    expect(result.points).toEqual(square);
  });

  it("双击边线时在边上插入顶点，离端点过近则拒绝", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 }
    ];
    const inserted = insertPolygonVertex(square, 0, { x: 103, y: 6 }, { bounds });
    expect(inserted.error).toBeNull();
    expect(inserted.index).toBe(1);
    expect(inserted.points[1]).toEqual({ x: 100, y: 0 });
    expect(inserted.points).toHaveLength(5);

    const rejected = insertPolygonVertex(square, 0, { x: 4, y: 0 }, { bounds });
    expect(rejected.error).toContain("端点太近");
  });

  it("删除顶点至少保留 3 个，并更新轮廓", () => {
    const deleted = deletePolygonVertex(polygon, 3, {});
    expect(deleted.error).toBeNull();
    expect(deleted.points).toHaveLength(5);

    const triangle = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 100 }
    ];
    expect(deletePolygonVertex(triangle, 0, {}).error).toContain("至少保留 3 个");
  });

  it("最近边投影用于双击加点命中判断", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 }
    ];
    const closest = closestPointOnPolygonEdge(square, { x: 110, y: 10 });
    expect(closest?.edgeIndex).toBe(0);
    expect(closest?.point.x).toBeCloseTo(110, 6);
    expect(closest?.point.y).toBeCloseTo(0, 6);
    expect(closest?.distance).toBeCloseTo(10, 6);
  });
});
