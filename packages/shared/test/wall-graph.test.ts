import { describe, expect, it } from "vitest";
import {
  buildLayoutWalls,
  findRoomOverlaps,
  hydrateLayoutWalls,
  layoutWallsFor,
  mergeSelectedWallNodes,
  migrateLayoutToWallGraph,
  remapRoomWallIds,
  resolveOpenings,
  roomWallNodeIds,
  syncRoomsWithWalls,
  translateWallNodes,
  validateLayoutWallGraph,
  type LayoutOpening,
  type LayoutRoom
} from "../src/index";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
];

function door(wallId: string, t: number): LayoutOpening {
  return {
    id: "door-1",
    kind: "door",
    wallId,
    anchor: { x: 400, y: 200 },
    t,
    widthM: 0.9,
    heightM: 2.1,
    sillM: 0,
    hinge: "start",
    swing: "in",
    updatedAt: "2026-12-12T00:00:00.000Z"
  };
}

describe("墙图迁移", () => {
  it("共享边只生成一段墙，两侧房间各自持有闭环引用", () => {
    const migrated = migrateLayoutToWallGraph(rooms);
    expect(migrated.warnings).toHaveLength(0);
    // 两个相邻矩形共 8 条边，去重后剩 7 段墙。
    expect(migrated.graph.walls).toHaveLength(7);
    const shared = migrated.graph.walls.filter((wall) => wall.roomIds.length === 2);
    expect(shared).toHaveLength(1);
    expect([...shared[0].roomIds].sort()).toEqual(["bedroom", "living"]);

    const living = migrated.rooms.find((room) => room.id === "living");
    const bedroom = migrated.rooms.find((room) => room.id === "bedroom");
    expect(living?.wallIds).toHaveLength(4);
    expect(bedroom?.wallIds).toHaveLength(4);
    expect(roomWallNodeIds(living as LayoutRoom, migrated.graph)).toHaveLength(4);
    // 轮廓不变，面积仍按原矩形计算。
    expect(living?.points).toHaveLength(4);
    expect(living?.width).toBe(300);
    expect(living?.height).toBe(200);
  });

  it("水合出的墙与派生墙同 ID，门窗迁移后仍然挂得上", () => {
    const migrated = migrateLayoutToWallGraph(rooms);
    const derived = buildLayoutWalls(rooms);
    const hydrated = hydrateLayoutWalls(migrated.graph, migrated.rooms);
    expect(hydrated.map((wall) => wall.id).sort()).toEqual(derived.walls.map((wall) => wall.id).sort());
    expect(hydrated.every((wall) => wall.length > 0)).toBe(true);

    const shared = hydrated.find((wall) => wall.roomIds.length === 2);
    expect(shared).toBeDefined();
    if (!shared) {
      return;
    }
    const resolved = resolveOpenings([door(shared.id, 0.5)], hydrated, 0.01);
    expect(resolved.unattached).toHaveLength(0);
    expect(resolved.resolved[0].wall.id).toBe(shared.id);
    expect(resolved.resolved[0].wall.kind).toBe("shared");
  });

  it("没有墙图的旧布局回退到派生墙，保证 2D/3D 仍能渲染", () => {
    const walls = layoutWallsFor({ rooms, wallNodes: [], walls: [] });
    expect(walls).toHaveLength(7);
    expect(walls.filter((wall) => wall.kind === "shared")).toHaveLength(1);
  });

  it("自由形状房间迁移后仍是同一组顶点", () => {
    const lShape: LayoutRoom[] = [{
      id: "l",
      name: "L 形",
      x: 100,
      y: 100,
      width: 300,
      height: 200,
      points: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
        { x: 400, y: 200 },
        { x: 250, y: 200 },
        { x: 250, y: 300 },
        { x: 100, y: 300 }
      ]
    }];
    const migrated = migrateLayoutToWallGraph(lShape);
    expect(migrated.warnings).toHaveLength(0);
    expect(migrated.graph.walls).toHaveLength(6);
    expect(migrated.rooms[0].points).toHaveLength(6);
    expect(migrated.rooms[0].wallIds).toHaveLength(6);
  });
});

describe("共享节点拖动", () => {
  it("拖动共享墙角后邻接房间一起变形，不留缝也不产生双墙", () => {
    const migrated = migrateLayoutToWallGraph(rooms);
    const shared = migrated.graph.walls.find((wall) => wall.roomIds.length === 2);
    if (!shared) {
      throw new Error("缺少共享墙");
    }
    const dragged = translateWallNodes(migrated.graph, [shared.a], 0, 40);
    const synced = syncRoomsWithWalls(migrated.rooms, dragged);
    const living = synced.find((room) => room.id === "living") as LayoutRoom;
    const bedroom = synced.find((room) => room.id === "bedroom") as LayoutRoom;

    // 墙段数量不变：共享墙被拉伸而不是复制出第二段。
    expect(dragged.walls).toHaveLength(migrated.graph.walls.length);
    expect(hydrateLayoutWalls(dragged, synced).filter((wall) => wall.roomIds.length === 2)).toHaveLength(1);

    // 被拖节点同时属于两个房间，两边轮廓的公共端点在数值上完全一致。
    const livingNodes = roomWallNodeIds(living, dragged);
    const bedroomNodes = roomWallNodeIds(bedroom, dragged);
    const common = livingNodes.filter((id) => bedroomNodes.includes(id));
    expect(common.sort()).toEqual([shared.a, shared.b].sort());
    const livingPoint = living.points?.find((point) => point.x === 400 && point.y === 140);
    const bedroomPoint = bedroom.points?.find((point) => point.x === 400 && point.y === 140);
    expect(livingPoint).toBeDefined();
    expect(bedroomPoint).toEqual(livingPoint);
  });
});

describe("顶点合并与重叠检测", () => {
  /** 位置略微错开的两个房间：4 条边互不重合，没有任何共享墙。 */
  const misaligned: LayoutRoom[] = [
    { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
    { id: "bedroom", name: "卧室", x: 404, y: 100, width: 200, height: 200 }
  ];

  function nodeIdAt(graph: { nodes: Array<{ id: string; x: number; y: number }> }, x: number, y: number): string {
    const node = graph.nodes.find((item) => item.x === x && item.y === y);
    if (!node) {
      throw new Error(`缺少节点 (${x}, ${y})`);
    }
    return node.id;
  }

  it("显式合并两个墙角后，两面贴合的墙去重成一段共享墙", () => {
    const migrated = migrateLayoutToWallGraph(misaligned);
    expect(migrated.graph.walls.filter((wall) => wall.roomIds.length === 2)).toHaveLength(0);
    expect(migrated.warnings).toHaveLength(0);

    // 上端两个顶点合并到 (402,100)，下端两个顶点合并到 (402,300)。
    const top = mergeSelectedWallNodes(
      migrated.graph,
      [nodeIdAt(migrated.graph, 400, 100), nodeIdAt(migrated.graph, 404, 100)],
      { x: 402, y: 100 }
    );
    expect(top.merged).toBe(1);
    expect(top.removed).toHaveLength(0);
    expect(top.target).toEqual({ x: 402, y: 100 });

    const bottom = mergeSelectedWallNodes(
      top.graph,
      [nodeIdAt(top.graph, 400, 300), nodeIdAt(top.graph, 404, 300)],
      { x: 402, y: 300 }
    );
    expect(bottom.merged).toBe(1);

    const rooms = syncRoomsWithWalls(remapRoomWallIds(migrated.rooms, bottom.wallIdMap), bottom.graph);
    const shared = hydrateLayoutWalls(bottom.graph, rooms).filter((wall) => wall.roomIds.length === 2);
    expect(shared).toHaveLength(1);
    expect([...shared[0].roomIds].sort()).toEqual(["bedroom", "living"]);
    expect(shared[0].a.x).toBe(402);
    expect(shared[0].b.x).toBe(402);

    // 两侧房间都引用同一段墙，轮廓在 x=402 处完全贴合。
    const living = rooms.find((room) => room.id === "living") as LayoutRoom;
    const bedroom = rooms.find((room) => room.id === "bedroom") as LayoutRoom;
    expect(living.wallIds).toContain(shared[0].id);
    expect(bedroom.wallIds).toContain(shared[0].id);
    expect(living.points?.some((point) => point.x === 402)).toBe(true);
    expect(bedroom.points?.some((point) => point.x === 402)).toBe(true);
  });

  it("没有选中顶点时不做任何自动吸附", () => {
    const migrated = migrateLayoutToWallGraph(misaligned);
    expect(mergeSelectedWallNodes(migrated.graph, []).merged).toBe(0);
    expect(mergeSelectedWallNodes(migrated.graph, [nodeIdAt(migrated.graph, 400, 100)]).merged).toBe(0);
    const repeated = mergeSelectedWallNodes(migrated.graph, [
      nodeIdAt(migrated.graph, 400, 100),
      nodeIdAt(migrated.graph, 400, 100)
    ]);
    expect(repeated.merged).toBe(0);
    expect(repeated.graph).toBe(migrated.graph);
  });

  it("合并同一段墙的两端会退化成点，墙段 ID 交给调用方拒绝", () => {
    const migrated = migrateLayoutToWallGraph(misaligned);
    const wall = migrated.graph.walls[0];
    const result = mergeSelectedWallNodes(migrated.graph, [wall.a, wall.b]);
    expect(result.merged).toBe(1);
    expect(result.removed).toContain(wall.id);
  });

  it("房间重叠会被检出，作为保存门禁依据", () => {
    expect(findRoomOverlaps(rooms)).toHaveLength(0);
    const overlaps = findRoomOverlaps([
      { id: "a", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
      { id: "b", name: "卧室", x: 300, y: 150, width: 300, height: 200 }
    ]);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].names).toEqual(["客厅", "卧室"]);
  });

  it("墙图校验能报出悬空墙与断环房间", () => {
    const migrated = migrateLayoutToWallGraph(rooms);
    expect(validateLayoutWallGraph(migrated.graph, migrated.rooms)).toHaveLength(0);

    const broken = {
      nodes: migrated.graph.nodes,
      walls: migrated.graph.walls.slice(1)
    };
    const errors = validateLayoutWallGraph(broken, migrated.rooms);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((message) => message.includes("悬空") || message.includes("闭合"))).toBe(true);
  });
});
