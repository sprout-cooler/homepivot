import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findInsertTarget, INSERT_MAX_DISTANCE } from "../src/room-insert";
import { insertPolygonVertex } from "../src/room-editor";
import { createHistory, recordSnapshot, undoSnapshot } from "../src/layout-history";
import type { LayoutPoint, LayoutRoom } from "../../../packages/shared/src/index";

const square: LayoutPoint[] = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 300 },
  { x: 100, y: 300 }
];

const bounds = { bounds: { width: 1000, height: 700 }, minEdgeLength: 12 };

describe("加点模式：落点投影与吸附", () => {
  it("在最近的墙边线上取投影点，超出阈值不返回目标", () => {
    const rooms: LayoutRoom[] = [
      { id: "living", name: "客厅", x: 100, y: 100, width: 200, height: 200, points: square }
    ];
    const target = findInsertTarget({ x: 210, y: 96 }, rooms);
    expect(target).not.toBeNull();
    expect(target?.roomId).toBe("living");
    expect(target?.edgeIndex).toBe(0);
    expect(target?.point).toEqual({ x: 210, y: 100 });
    expect(target?.distance).toBeCloseTo(4, 6);

    expect(findInsertTarget({ x: 210, y: 100 + INSERT_MAX_DISTANCE + 6 }, rooms)).toBeNull();
  });

  it("水平边沿边方向吸附到网格，插入点仍落在墙线上", () => {
    const result = insertPolygonVertex(square, 0, { x: 153, y: 104 }, bounds);
    expect(result.error).toBeNull();
    expect(result.index).toBe(1);
    expect(result.points[1]).toEqual({ x: 150, y: 100 });
  });

  it("斜边沿边方向吸附，插入点不会离开线段", () => {
    const triangle: LayoutPoint[] = [
      { x: 0, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 }
    ];
    const result = insertPolygonVertex(triangle, 0, { x: 100, y: 110 }, bounds);
    expect(result.error).toBeNull();
    const inserted = result.points[1];
    // 投影 (105,105) 后沿边距离吸附到 150，因此仍严格在 y=x 上。
    expect(inserted.x).toBeCloseTo(inserted.y, 6);
    expect(Math.hypot(inserted.x, inserted.y)).toBeCloseTo(150, 4);
  });
});

describe("加点模式：非法插入拒绝", () => {
  it("离端点过近时拒绝并说明原因", () => {
    const near = insertPolygonVertex(square, 0, { x: 104, y: 100 }, bounds);
    expect(near.error).toContain("离端点太近");
    expect(near.index).toBe(-1);
    expect(near.points).toEqual(square);
  });

  it("与已有顶点重合时拒绝", () => {
    const duplicate = insertPolygonVertex(square, 0, { x: 100, y: 100 }, bounds);
    expect(duplicate.error).toContain("已有顶点");
  });

  it("边太短（退化边）时拒绝", () => {
    const thin: LayoutPoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 100 },
      { x: 0, y: 100 }
    ];
    const result = insertPolygonVertex(thin, 0, { x: 5, y: 0 }, bounds);
    expect(result.error).toContain("边太短");
  });

  it("插入后自交时拒绝", () => {
    const bowtie: LayoutPoint[] = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 100, y: 300 },
      { x: 500, y: 300 }
    ];
    const result = insertPolygonVertex(bowtie, 0, { x: 200, y: 100 }, bounds);
    expect(result.error).toContain("自交");
    expect(result.points).toEqual(bowtie);
  });
});

describe("加点模式：撤销与入口", () => {
  it("插入顶点后可撤销回原点集", () => {
    const before = { points: square.map((point) => ({ ...point })) };
    const history = recordSnapshot(createHistory<{ points: LayoutPoint[] }>(), before);
    const result = insertPolygonVertex(before.points, 1, { x: 300, y: 220 }, bounds);
    expect(result.error).toBeNull();
    const after = { points: result.points };
    expect(after.points).toHaveLength(5);

    const undone = undoSnapshot(history, after);
    expect(undone).not.toBeNull();
    expect((undone as { snapshot: { points: LayoutPoint[] } }).snapshot.points).toEqual(before.points);
  });

  it("双击只在画房间闭合时生效，不再是插点入口", () => {
    const source = readFileSync("apps/web/src/pages/LayoutPage.tsx", "utf8");
    const matches = source.match(/onDoubleClick/g) ?? [];
    expect(matches).toHaveLength(1);
    const line = source.split("\n").find((item) => item.includes("onDoubleClick")) ?? "";
    expect(line).toContain("finishDrawing");
    expect(source).not.toContain("onRoomDoubleClick");
  });
});
