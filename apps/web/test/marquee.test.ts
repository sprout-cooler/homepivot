import { describe, expect, it } from "vitest";
import {
  applyMarqueeSelection,
  canStartMarquee,
  imageDragEnabled,
  isMarqueeDrag,
  marqueeBoxFromPoints,
  marqueeContainsVertex,
  marqueeVertexHits
} from "../src/marquee-select";
import { roomBounds, type LayoutRoom } from "../../../packages/shared/src/index";

const box = marqueeBoxFromPoints({ x: 100, y: 100 }, { x: 300, y: 300 });

const rooms: LayoutRoom[] = [
  {
    id: "living",
    name: "客厅",
    ...roomBounds({ x: 100, y: 100, width: 200, height: 200 }),
    points: [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
      { x: 100, y: 300 }
    ]
  },
  {
    id: "bedroom",
    name: "卧室",
    ...roomBounds({ x: 300, y: 100, width: 200, height: 200 }),
    points: [
      { x: 300, y: 100 },
      { x: 500, y: 100 },
      { x: 500, y: 300 },
      { x: 300, y: 300 }
    ]
  }
];

function resolve(room: LayoutRoom, index: number): string {
  // 两个房间在 x=300 处共用节点，用于验证去重。
  const point = (room.points as Array<{ x: number; y: number }>)[index];
  return `node-${point.x}-${point.y}`;
}

describe("底图锁定", () => {
  const base = { isAdmin: true, calibrating: false, drawing: false, insertMode: false };

  it("锁定后底图不响应拖动，未锁定仍可拖", () => {
    expect(imageDragEnabled({ ...base, locked: true })).toBe(false);
    expect(imageDragEnabled({ ...base, locked: false })).toBe(true);
  });

  it("画房间、加点、标定或非管理员时不响应拖动", () => {
    expect(imageDragEnabled({ ...base, locked: false, drawing: true })).toBe(false);
    expect(imageDragEnabled({ ...base, locked: false, insertMode: true })).toBe(false);
    expect(imageDragEnabled({ ...base, locked: false, calibrating: true })).toBe(false);
    expect(imageDragEnabled({ ...base, locked: false, isAdmin: false })).toBe(false);
  });
});

describe("拖框选点", () => {
  it("移动不足 4px 视为点击，达到阈值才算框选", () => {
    expect(isMarqueeDrag({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(false);
    expect(isMarqueeDrag({ x: 0, y: 0 }, { x: 0, y: 4 })).toBe(true);
    expect(isMarqueeDrag({ x: 0, y: 0 }, { x: 5, y: 5 })).toBe(true);
  });

  it("顶点落在框内或距框边 6px 内都算命中", () => {
    expect(marqueeContainsVertex(box, { x: 200, y: 200 })).toBe(true);
    expect(marqueeContainsVertex(box, { x: 100, y: 100 })).toBe(true);
    expect(marqueeContainsVertex(box, { x: 306, y: 200 })).toBe(true);
    expect(marqueeContainsVertex(box, { x: 306.5, y: 200 })).toBe(false);
    expect(marqueeContainsVertex(box, { x: 200, y: 93.5 })).toBe(false);
  });

  it("框选命中去重，未挂墙图的顶点不参与", () => {
    const hits = marqueeVertexHits(box, rooms, resolve);
    // 客厅 4 个角 + 卧室左侧 2 个角，其中 (300,100)/(300,300) 共用节点。
    expect(hits.sort()).toEqual([
      "node-100-100",
      "node-100-300",
      "node-300-100",
      "node-300-300"
    ].sort());

    const withMissing = marqueeVertexHits(box, rooms, () => null);
    expect(withMissing).toHaveLength(0);
  });

  it("Shift 拖动为追加，普通拖动替换已有选择", () => {
    expect(applyMarqueeSelection(["a"], ["b"], true)).toEqual(["a", "b"]);
    expect(applyMarqueeSelection(["a", "b"], ["b", "c"], true)).toEqual(["a", "b", "c"]);
    expect(applyMarqueeSelection(["a"], ["b"], false)).toEqual(["b"]);
  });

  it("框选只在未拖底图、未进入其它模式时生效", () => {
    const base = { hasImage: true, imageLocked: true, drawing: false, insertMode: false, calibrating: false };
    expect(canStartMarquee(base)).toBe(true);
    expect(canStartMarquee({ ...base, imageLocked: false })).toBe(false);
    expect(canStartMarquee({ ...base, drawing: true })).toBe(false);
    expect(canStartMarquee({ ...base, insertMode: true })).toBe(false);
    expect(canStartMarquee({ ...base, calibrating: true })).toBe(false);
    // 没有底图时不存在拖动冲突，允许框选。
    expect(canStartMarquee({ ...base, hasImage: false, imageLocked: false })).toBe(true);
  });
});
