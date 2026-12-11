import { describe, expect, it } from "vitest";
import {
  buildFurniture,
  furnitureArchetypeFor,
  type FurniturePiece
} from "../src/scene-furniture";
import type { SceneRoom } from "../src/scene-model";

function room(id: string, name: string, x: number, y: number, width: number, height: number): SceneRoom {
  return {
    id,
    name,
    areaM2: (width * height) / 10000,
    label: { x: x + width / 2, y: y + height / 2 },
    outline: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height }
    ]
  };
}

function byKey(pieces: FurniturePiece[], key: string): FurniturePiece | undefined {
  return pieces.find((piece) => piece.key.endsWith(`:${key}`));
}

describe("furnitureArchetypeFor", () => {
  it("按房间名识别主流空间", () => {
    expect(furnitureArchetypeFor("主卧")).toBe("bedroom");
    expect(furnitureArchetypeFor("客厅")).toBe("living");
    expect(furnitureArchetypeFor("餐厅")).toBe("dining");
    expect(furnitureArchetypeFor("厨房")).toBe("kitchen");
    expect(furnitureArchetypeFor("卫生间")).toBe("bath");
    expect(furnitureArchetypeFor("书房")).toBe("study");
    expect(furnitureArchetypeFor("玄关")).toBe("other");
    expect(furnitureArchetypeFor("")).toBe("other");
  });
});

describe("buildFurniture", () => {
  it("未标定时不摆放家具", () => {
    expect(buildFurniture([room("r1", "客厅", 0, 0, 400, 300)], null)).toEqual([]);
    expect(buildFurniture([room("r1", "客厅", 0, 0, 400, 300)], 0)).toEqual([]);
  });

  it("卧室给出床、床头柜与床垫叠放", () => {
    const target = room("r1", "主卧", 100, 100, 380, 280);
    const pieces = buildFurniture([target], 0.01);
    const frame = byKey(pieces, "bed-frame");
    const mattress = byKey(pieces, "bed-mattress");
    expect(frame).toBeDefined();
    expect(mattress).toBeDefined();
    expect(byKey(pieces, "nightstand-a")).toBeDefined();
    expect(byKey(pieces, "nightstand-b")).toBeDefined();
    expect(mattress!.liftM).toBeGreaterThan(frame!.heightM * 0.8);
    expect(mattress!.widthM).toBeLessThan(frame!.widthM);
  });

  it("家具不会摆到房间外", () => {
    const rooms = [
      room("r1", "客厅", 60, 60, 440, 340),
      room("r2", "餐厅", 500, 60, 240, 340),
      room("r3", "厨房", 740, 60, 300, 200),
      room("r4", "主卧", 60, 400, 380, 280),
      room("r5", "次卧", 440, 400, 300, 280),
      room("r6", "卫生间", 740, 260, 300, 420)
    ];
    const mpp = 0.01;
    const pieces = buildFurniture(rooms, mpp);
    expect(pieces.length).toBeGreaterThan(20);
    for (const piece of pieces) {
      const owner = rooms.find((item) => item.id === piece.roomId);
      expect(owner).toBeDefined();
      const xs = owner!.outline.map((point) => point.x);
      const ys = owner!.outline.map((point) => point.y);
      const margin = 4;
      expect(piece.x).toBeGreaterThan(Math.min(...xs) - margin);
      expect(piece.x).toBeLessThan(Math.max(...xs) + margin);
      expect(piece.y).toBeGreaterThan(Math.min(...ys) - margin);
      expect(piece.y).toBeLessThan(Math.max(...ys) + margin);
      expect(piece.widthM).toBeGreaterThan(0);
      expect(piece.depthM).toBeGreaterThan(0);
      expect(piece.heightM).toBeGreaterThan(0);
      expect(piece.liftM).toBeGreaterThanOrEqual(0);
    }
  });

  it("厨房、卫生间与书房各自给出对应器具", () => {
    const kitchen = buildFurniture([room("k", "厨房", 0, 0, 300, 220)], 0.01);
    expect(byKey(kitchen, "counter-back")).toBeDefined();
    expect(byKey(kitchen, "fridge")).toBeDefined();

    const bath = buildFurniture([room("b", "卫生间", 0, 0, 300, 240)], 0.01);
    expect(byKey(bath, "toilet")).toBeDefined();
    expect(byKey(bath, "basin")).toBeDefined();

    const study = buildFurniture([room("s", "书房", 0, 0, 300, 260)], 0.01);
    expect(byKey(study, "desk")).toBeDefined();
    expect(byKey(study, "shelf")).toBeDefined();
  });

  it("太小的房间不放家具", () => {
    expect(buildFurniture([room("tiny", "主卧", 0, 0, 90, 90)], 0.01)).toEqual([]);
  });

  it("房间不足原型尺寸时按比例缩小而不是溢出", () => {
    const small = room("r1", "客厅", 0, 0, 260, 240);
    const pieces = buildFurniture([small], 0.01);
    expect(pieces.length).toBeGreaterThan(0);
    const sofa = byKey(pieces, "sofa");
    expect(sofa).toBeDefined();
    expect(sofa!.widthM).toBeLessThan(2.2);
    expect(sofa!.x).toBeGreaterThan(0);
    expect(sofa!.x).toBeLessThan(260);
  });
});
