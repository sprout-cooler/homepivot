import { describe, expect, it } from "vitest";
import {
  checkDraftRoom,
  closeDraftPoints,
  draftRoomShape,
  snapDraftPoint
} from "../src/room-draw";
import { collectSnapCandidates } from "../src/plan-snap";
import {
  buildLayoutWalls,
  migrateLayoutToWallGraph,
  hydrateLayoutWalls,
  type LayoutPoint,
  type LayoutRoom
} from "../../../packages/shared/src/index";

const existing: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 200, height: 200 }
];

function square(x: number, y: number, size: number): LayoutPoint[] {
  return [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size }
  ];
}

describe("点连线绘制房间", () => {
  it("四边形草稿可以闭合，包围盒与顶点一致", () => {
    const points = square(500, 500, 200);
    const check = checkDraftRoom(points, []);
    expect(check.ok).toBe(true);
    expect(check.code).toBe("ok");

    const shape = draftRoomShape(points);
    expect(shape.points).toHaveLength(4);
    expect(shape).toMatchObject({ x: 500, y: 500, width: 200, height: 200 });
  });

  it("少于三个点、退化边与自交都会被拒绝", () => {
    expect(checkDraftRoom([{ x: 0, y: 0 }, { x: 100, y: 0 }], []).code).toBe("too-few");

    const duplicated = [
      { x: 100, y: 100 },
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 }
    ];
    expect(checkDraftRoom(duplicated, []).code).toBe("degenerate");

    const tiny = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 }
    ];
    expect(checkDraftRoom(tiny, []).code).toBe("degenerate");

    // 交叉的「蝴蝶结」：面积不为零，但边线相交。
    const bowtie = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 100, y: 300 },
      { x: 500, y: 300 }
    ];
    const selfIntersect = checkDraftRoom(bowtie, []);
    expect(selfIntersect.code).toBe("self-intersect");
    expect(selfIntersect.message).toContain("自交");
  });

  it("与已有房间重叠时拒绝闭合，并点出房间名", () => {
    const overlapping = square(150, 150, 200);
    const check = checkDraftRoom(overlapping, existing);
    expect(check.ok).toBe(false);
    expect(check.code).toBe("overlap");
    expect(check.message).toContain("客厅");
    expect(check.message).toContain("不允许闭合");
  });

  it("贴墙相邻（共用一面墙）不算重叠", () => {
    const adjacent = square(300, 100, 200);
    expect(checkDraftRoom(adjacent, existing).ok).toBe(true);
  });

  it("吸附墙角后新房间与已有房间共用节点，闭合即生成共享墙", () => {
    const walls = buildLayoutWalls(existing).walls;
    const candidates = collectSnapCandidates(existing, walls);
    const snapped = snapDraftPoint({ x: 97, y: 303 }, candidates, walls, { thresholdPx: 14 });
    expect(snapped.point).toEqual({ x: 100, y: 300 });
    expect(snapped.label).toContain("吸附墙角");

    // 新房间从客厅左下角起步，顶边沿客厅底边（y=300）绘制，最后点回起点闭合。
    const draft: LayoutPoint[] = [
      snapped.point,
      { x: 100, y: 500 },
      { x: 300, y: 500 },
      { x: 300, y: 300 },
      { x: 100, y: 300 }
    ];
    const closed = closeDraftPoints(draft);
    expect(closed).toHaveLength(4);
    expect(closed[0]).toEqual({ x: 100, y: 300 });

    const shape = draftRoomShape(closed);
    const room: LayoutRoom = { id: "kitchen", name: "厨房", ...shape };
    expect(checkDraftRoom(closed, existing).ok).toBe(true);
    const migrated = migrateLayoutToWallGraph([existing[0], room]);
    const shared = hydrateLayoutWalls(migrated.graph, migrated.rooms).filter((wall) => wall.roomIds.length === 2);
    expect(shared).toHaveLength(1);
    expect([...shared[0].roomIds].sort()).toEqual(["kitchen", "living"]);
    // 共享墙落在客厅底边 y=300 上。
    expect(shared[0].a.y).toBe(300);
    expect(shared[0].b.y).toBe(300);
  });
});
