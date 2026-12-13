import { describe, expect, it } from "vitest";
import { createHistory, recordSnapshot, undoSnapshot } from "../src/layout-history";
import {
  hydrateLayoutWalls,
  mergeSelectedWallNodes,
  migrateLayoutToWallGraph,
  remapRoomWallIds,
  syncRoomsWithWalls,
  type LayoutRoom,
  type LayoutWallEdge,
  type LayoutWallNode
} from "../../../packages/shared/src/index";

interface DraftLayout {
  rooms: LayoutRoom[];
  wallNodes: LayoutWallNode[];
  walls: LayoutWallEdge[];
}

/** 位置错开 4px 的两个房间：未合并前没有任何共享墙。 */
const misaligned: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 404, y: 100, width: 200, height: 200 }
];

function nodeIdAt(nodes: readonly LayoutWallNode[], x: number, y: number): string {
  const node = nodes.find((item) => item.x === x && item.y === y);
  if (!node) {
    throw new Error(`缺少节点 (${x}, ${y})`);
  }
  return node.id;
}

function sharedWallCount(layout: DraftLayout): number {
  return hydrateLayoutWalls({ nodes: layout.wallNodes, walls: layout.walls }, layout.rooms)
    .filter((wall) => wall.roomIds.length === 2)
    .length;
}

describe("顶点合并的撤销", () => {
  it("合并两个墙角生成共享墙后，撤销能回到合并前且没有共享墙", () => {
    const migrated = migrateLayoutToWallGraph(misaligned);
    const before: DraftLayout = {
      rooms: migrated.rooms,
      wallNodes: migrated.graph.nodes,
      walls: migrated.graph.walls
    };
    expect(sharedWallCount(before)).toBe(0);

    const top = mergeSelectedWallNodes(
      { nodes: before.wallNodes, walls: before.walls },
      [nodeIdAt(before.wallNodes, 400, 100), nodeIdAt(before.wallNodes, 404, 100)],
      { x: 402, y: 100 }
    );
    const bottom = mergeSelectedWallNodes(
      top.graph,
      [nodeIdAt(top.graph.nodes, 400, 300), nodeIdAt(top.graph.nodes, 404, 300)],
      { x: 402, y: 300 }
    );
    const merged: DraftLayout = {
      rooms: syncRoomsWithWalls(remapRoomWallIds(before.rooms, bottom.wallIdMap), bottom.graph),
      wallNodes: bottom.graph.nodes,
      walls: bottom.graph.walls
    };
    expect(sharedWallCount(merged)).toBe(1);

    const history = recordSnapshot(createHistory<DraftLayout>(), before);
    const undone = undoSnapshot(history, merged);
    expect(undone).not.toBeNull();
    const restored = (undone as { snapshot: DraftLayout }).snapshot;
    expect(restored.wallNodes).toEqual(before.wallNodes);
    expect(restored.rooms).toEqual(before.rooms);
    expect(sharedWallCount(restored)).toBe(0);
  });
});
