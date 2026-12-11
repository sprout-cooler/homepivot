import { describe, expect, it } from "vitest";
import {
  buildLayoutWalls,
  nearestLayoutWall,
  pointOnWall,
  resolveOpenings,
  type LayoutOpening,
  type LayoutRoom
} from "../src/index";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
];

function door(wallId: string, t: number, anchor = { x: 400, y: 200 }): LayoutOpening {
  return {
    id: "door-1",
    kind: "door",
    wallId,
    anchor,
    t,
    widthM: 0.9,
    heightM: 2.1,
    sillM: 0,
    hinge: "start",
    swing: "in",
    updatedAt: "2026-12-11T00:00:00.000Z"
  };
}

describe("派生墙图", () => {
  it("端点规范化并去重，共享边只生成一段墙", () => {
    const graph = buildLayoutWalls(rooms);
    // 两个相邻矩形共 8 条边，中间共享边去重后剩 7 段。
    expect(graph.walls).toHaveLength(7);
    const shared = graph.walls.filter((wall) => wall.kind === "shared");
    expect(shared).toHaveLength(1);
    expect([...shared[0].roomIds].sort()).toEqual(["bedroom", "living"]);
    expect(graph.walls.filter((wall) => wall.kind === "exterior")).toHaveLength(6);
    expect(new Set(graph.walls.map((wall) => wall.id)).size).toBe(graph.walls.length);
    expect(graph.overlaps).toHaveLength(0);
    expect(graph.warnings).toHaveLength(0);
  });

  it("T 型接点会切分墙段，自由形状按顶点数生成外墙", () => {
    const graph = buildLayoutWalls([
      { id: "hall", name: "走廊", x: 0, y: 0, width: 400, height: 100 },
      { id: "den", name: "书房", x: 100, y: 100, width: 100, height: 100 }
    ]);
    // 书房顶边把走廊底边切成两段，共享段单独保留。
    const shared = graph.walls.filter((wall) => wall.kind === "shared");
    expect(shared.length).toBeGreaterThanOrEqual(1);
    expect(shared.every((wall) => wall.roomIds.length === 2)).toBe(true);

    const lShape = buildLayoutWalls([{
      id: "l",
      name: "L 形",
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      points: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
        { x: 400, y: 200 },
        { x: 250, y: 200 },
        { x: 250, y: 300 },
        { x: 100, y: 300 }
      ]
    }]);
    expect(lShape.walls).toHaveLength(6);
    expect(lShape.walls.every((wall) => wall.kind === "exterior")).toBe(true);
    const totalLength = lShape.walls.reduce((sum, wall) => sum + wall.length, 0);
    expect(totalLength).toBeCloseTo(300 + 100 + 150 + 100 + 150 + 200, 6);
  });

  it("房间重叠时给出警告，重叠区域不生成墙", () => {
    const graph = buildLayoutWalls([
      { id: "a", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
      { id: "b", name: "卧室", x: 300, y: 150, width: 300, height: 200 }
    ]);
    expect(graph.overlaps).toHaveLength(1);
    expect(graph.warnings[0]).toContain("重叠");
    // 落在对方房间内部的墙段被丢弃，避免重叠区域出现穿模墙体。
    const insideOther = graph.walls.filter((wall) => {
      const mid = { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 };
      const insideA = mid.x > 101 && mid.x < 399 && mid.y > 101 && mid.y < 299;
      const insideB = mid.x > 301 && mid.x < 599 && mid.y > 151 && mid.y < 349;
      return insideA || insideB;
    });
    expect(insideOther).toHaveLength(0);
    expect(graph.walls.length).toBeLessThan(12);
    expect(graph.walls.every((wall) => wall.length > 0)).toBe(true);
  });

  it("最近墙查询返回归一化位置，点在墙外侧不会被吸附", () => {
    const graph = buildLayoutWalls(rooms);
    const shared = graph.walls.find((wall) => wall.kind === "shared");
    expect(shared).toBeDefined();
    if (!shared) {
      return;
    }
    const hit = nearestLayoutWall(graph.walls, { x: 401, y: 200 }, 20);
    expect(hit?.wall.id).toBe(shared.id);
    expect(hit?.t).toBeCloseTo(0.5, 2);
    expect(nearestLayoutWall(graph.walls, { x: -500, y: -500 }, 20)).toBeNull();
    expect(pointOnWall(shared, 0).x).toBeCloseTo(shared.a.x, 6);
  });
});

describe("门窗挂载", () => {
  it("按 wallId 命中墙段并按标定换算像素尺寸", () => {
    const graph = buildLayoutWalls(rooms);
    const shared = graph.walls.find((wall) => wall.kind === "shared");
    if (!shared) {
      throw new Error("缺少共享墙");
    }
    const result = resolveOpenings([door(shared.id, 0.5)], graph.walls, 0.01);
    expect(result.unattached).toHaveLength(0);
    expect(result.resolved).toHaveLength(1);
    expect(result.resolved[0].wall.id).toBe(shared.id);
    expect(result.resolved[0].width).toBeCloseTo(90, 6);
    expect(result.resolved[0].height).toBeCloseTo(210, 6);
    expect(result.resolved[0].distance).toBeCloseTo(shared.length * 0.5, 4);
  });

  it("墙 ID 失效时按 anchor 重新就近附着，找不到则标记未挂载", () => {
    const graph = buildLayoutWalls(rooms);
    const stale = resolveOpenings([door("wall-missing", 0.5, { x: 402, y: 220 })], graph.walls, 0.01);
    expect(stale.resolved).toHaveLength(1);
    expect(stale.resolved[0].wall.kind).toBe("shared");

    const lost = resolveOpenings([door("wall-missing", 0.5, { x: 900, y: 600 })], graph.walls, 0.01);
    expect(lost.resolved).toHaveLength(0);
    expect(lost.unattached).toHaveLength(1);
  });

  it("未标定时使用名义比例回退，宽度不会超过墙长", () => {
    const graph = buildLayoutWalls([{
      id: "tiny",
      name: "小间",
      x: 0,
      y: 0,
      width: 40,
      height: 40
    }]);
    const opening: LayoutOpening = {
      ...door(graph.walls[0].id, 0.5, { x: 20, y: 0 }),
      widthM: 6
    };
    const result = resolveOpenings([opening], graph.walls, null);
    expect(result.resolved).toHaveLength(1);
    expect(result.resolved[0].width).toBeLessThanOrEqual(40 * 0.92 + 1e-6);
  });
});
