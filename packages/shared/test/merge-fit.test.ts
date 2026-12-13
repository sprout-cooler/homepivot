import { describe, expect, it } from "vitest";
import {
  classifyRoomOverlaps,
  planWallNodeMerge,
  validateLayoutWallGraph,
  type LayoutRoom,
  type LayoutWallEdge,
  type LayoutWallNode
} from "../src/index";

function room(
  id: string,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  wallIds: string[]
): LayoutRoom {
  return {
    id,
    name,
    x,
    y,
    width,
    height,
    points: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height }
    ],
    wallIds
  };
}

function edge(id: string, a: string, b: string, roomIds: string[]): LayoutWallEdge {
  return { id, a, b, thicknessM: null, roomIds };
}

/**
 * 两间房左右相接，左房右边界在 x=300，右房左边界在 x=298：
 * 边界错开 2px，属于「贴合」而不是真重叠。
 */
function offsetPair() {
  const nodes: LayoutWallNode[] = [
    { id: "a1", x: 100, y: 100 },
    { id: "a2", x: 300, y: 100 },
    { id: "a3", x: 300, y: 300 },
    { id: "a4", x: 100, y: 300 },
    { id: "b1", x: 298, y: 100 },
    { id: "b2", x: 498, y: 100 },
    { id: "b3", x: 498, y: 300 },
    { id: "b4", x: 298, y: 300 }
  ];
  const walls: LayoutWallEdge[] = [
    edge("a-top", "a1", "a2", ["living"]),
    edge("a-right", "a2", "a3", ["living"]),
    edge("a-bottom", "a3", "a4", ["living"]),
    edge("a-left", "a4", "a1", ["living"]),
    edge("b-top", "b1", "b2", ["bedroom"]),
    edge("b-left", "b1", "b4", ["bedroom"]),
    edge("b-bottom", "b4", "b3", ["bedroom"]),
    edge("b-right", "b3", "b2", ["bedroom"])
  ];
  const rooms = [
    room("living", "客厅", 100, 100, 200, 200, ["a-top", "a-right", "a-bottom", "a-left"]),
    room("bedroom", "卧室", 298, 100, 200, 200, ["b-top", "b-left", "b-bottom", "b-right"])
  ];
  return { wallNodes: nodes, walls, rooms };
}

function applyPlan(
  layout: { wallNodes: LayoutWallNode[]; walls: LayoutWallEdge[]; rooms: LayoutRoom[] },
  nodeIds: string[]
) {
  const plan = planWallNodeMerge(layout, nodeIds, { wallHalfThicknessPx: 6 / 2 });
  if (!plan.ok) {
    return { plan, layout };
  }
  return {
    plan,
    layout: { wallNodes: plan.graph.nodes, walls: plan.graph.walls, rooms: plan.rooms }
  };
}

describe("相邻贴合与真重叠分类", () => {
  it("错开 2px 的两间房算贴合，重叠 100px 才算真重叠", () => {
    const near = classifyRoomOverlaps([
      room("a", "客厅", 100, 100, 200, 200, []),
      room("b", "卧室", 298, 100, 200, 200, [])
    ]);
    expect(near).toHaveLength(1);
    expect(near[0].kind).toBe("adjacent");
    expect(near[0].width).toBeLessThanOrEqual(2);

    const real = classifyRoomOverlaps([
      room("a", "客厅", 100, 100, 200, 200, []),
      room("b", "卧室", 200, 100, 200, 200, [])
    ]);
    expect(real).toHaveLength(1);
    expect(real[0].kind).toBe("overlap");
    expect(real[0].ratio).toBeGreaterThan(0.4);
  });
});

describe("合并顶点：先合并重建再校验", () => {
  it("2px 错位的两间房合并后视为贴合，无重叠且只剩一段共享墙", () => {
    const first = applyPlan(offsetPair(), ["a2", "b1"]);
    expect(first.plan.ok).toBe(true);
    expect(first.plan.overlaps).toHaveLength(0);
    // 另一处 2px 错位由近邻节点吸附一并修正。
    expect(first.plan.snapped).toBeGreaterThanOrEqual(1);

    const shared = first.layout.walls.filter((wall) => wall.roomIds.length > 1);
    expect(shared).toHaveLength(1);
    expect(shared[0].roomIds.sort()).toEqual(["bedroom", "living"]);

    expect(validateLayoutWallGraph(
      { nodes: first.layout.wallNodes, walls: first.layout.walls },
      first.layout.rooms
    )).toHaveLength(0);
    for (const wall of first.layout.walls) {
      expect(wall.a).not.toBe(wall.b);
      const from = first.layout.wallNodes.find((node) => node.id === wall.a);
      const to = first.layout.wallNodes.find((node) => node.id === wall.b);
      expect(Math.hypot((from?.x ?? 0) - (to?.x ?? 0), (from?.y ?? 0) - (to?.y ?? 0))).toBeGreaterThan(0.1);
    }
    expect(classifyRoomOverlaps(first.layout.rooms).filter((item) => item.kind === "overlap")).toHaveLength(0);
  });

  it("真重叠合并被拒绝并回滚到合并前房间", () => {
    const overlapStart = {
      wallNodes: [
        { id: "a1", x: 100, y: 100 },
        { id: "a2", x: 300, y: 100 },
        { id: "a3", x: 300, y: 300 },
        { id: "a4", x: 100, y: 300 },
        { id: "b1", x: 200, y: 100 },
        { id: "b2", x: 400, y: 100 },
        { id: "b3", x: 400, y: 300 },
        { id: "b4", x: 200, y: 300 }
      ],
      walls: [
        edge("a-top", "a1", "a2", ["living"]),
        edge("a-right", "a2", "a3", ["living"]),
        edge("a-bottom", "a3", "a4", ["living"]),
        edge("a-left", "a4", "a1", ["living"]),
        edge("b-top", "b1", "b2", ["bedroom"]),
        edge("b-left", "b1", "b4", ["bedroom"]),
        edge("b-bottom", "b4", "b3", ["bedroom"]),
        edge("b-right", "b3", "b2", ["bedroom"])
      ],
      rooms: [
        room("living", "客厅", 100, 100, 200, 200, ["a-top", "a-right", "a-bottom", "a-left"]),
        room("bedroom", "卧室", 200, 100, 200, 200, ["b-top", "b-left", "b-bottom", "b-right"])
      ]
    };
    const plan = planWallNodeMerge(overlapStart, ["a2", "b1"], { wallHalfThicknessPx: 3 });
    expect(plan.ok).toBe(false);
    expect(plan.reason).toContain("重叠");
    expect(plan.reason).toContain("回滚");
    // 回滚：返回的房间仍是合并前的几何，调用方不会写入半成品。
    expect(plan.rooms).toEqual(overlapStart.rooms);
  });

  it("两点合并优先吸附到交汇节点，不把房间压塌", () => {
    const nodes: LayoutWallNode[] = [
      { id: "j", x: 300, y: 100 },
      { id: "k", x: 320, y: 100 },
      { id: "j2", x: 300, y: 300 },
      { id: "k2", x: 320, y: 300 },
      { id: "c", x: 300, y: 200 },
      { id: "m", x: 360, y: 200 }
    ];
    const walls: LayoutWallEdge[] = [
      edge("w1", "j", "j2", ["a"]),
      edge("w2", "j", "c", ["a"]),
      edge("w6", "j", "m", ["a"]),
      edge("w3", "k", "k2", ["b"]),
      edge("w4", "j2", "k2", ["b"]),
      edge("w5", "c", "j2", ["a"])
    ];
    const plan = planWallNodeMerge({ wallNodes: nodes, walls, rooms: [] }, ["j", "k"]);
    expect(plan.ok).toBe(true);
    // j 连接 3 段墙，吸附后落在 j 而不是两点中点 (310, 100)。
    expect(plan.target).toEqual({ x: 300, y: 100 });
  });
});
