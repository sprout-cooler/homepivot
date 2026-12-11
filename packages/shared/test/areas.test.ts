import { describe, expect, it } from "vitest";
import {
  FALLBACK_METERS_PER_PIXEL,
  sortRoomAreas,
  summarizeRoomAreas,
  type LayoutRoom
} from "../src/index";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 0, y: 0, width: 400, height: 300 },
  { id: "bedroom", name: "卧室", x: 400, y: 0, width: 200, height: 300 },
  {
    id: "study",
    name: "书房",
    x: 0,
    y: 300,
    width: 200,
    height: 200,
    points: [
      { x: 0, y: 300 },
      { x: 200, y: 300 },
      { x: 200, y: 500 },
      { x: 0, y: 500 }
    ]
  }
];

describe("全屋面积汇总", () => {
  it("按标定换算合计、占比与最大房间", () => {
    const summary = summarizeRoomAreas(rooms, 0.01);
    expect(summary.calibrated).toBe(true);
    expect(summary.metersPerPixel).toBeCloseTo(0.01, 6);
    // 400×300=120000 → 12 m²；200×300=60000 → 6 m²；200×200=40000 → 4 m²。
    expect(summary.totalM2).toBeCloseTo(22, 6);
    const living = summary.rooms.find((room) => room.id === "living");
    expect(living?.areaM2).toBeCloseTo(12, 6);
    expect(living?.share).toBeCloseTo(12 / 22, 6);
    expect(summary.largest?.id).toBe("living");
    expect(summary.rooms.reduce((sum, room) => sum + room.share, 0)).toBeCloseTo(1, 6);
  });

  it("未标定时回退名义比例并标记为估算", () => {
    const summary = summarizeRoomAreas(rooms, null);
    expect(summary.calibrated).toBe(false);
    expect(summary.metersPerPixel).toBeCloseTo(FALLBACK_METERS_PER_PIXEL, 6);
    expect(summary.totalM2).toBeGreaterThan(0);
    expect(summary.rooms).toHaveLength(3);
  });

  it("忽略零面积房间，房间为空时合计为 0", () => {
    const summary = summarizeRoomAreas([
      ...rooms,
      { id: "empty", name: "占位", x: 0, y: 0, width: 0, height: 0 }
    ], 0.01);
    expect(summary.rooms.map((room) => room.id)).not.toContain("empty");
    expect(summarizeRoomAreas([], 0.01)).toMatchObject({ totalM2: 0, rooms: [], largest: null });
  });

  it("多边形房间按顶点计算面积并记录顶点数", () => {
    const summary = summarizeRoomAreas(rooms, 0.01);
    const study = summary.rooms.find((room) => room.id === "study");
    expect(study?.areaM2).toBeCloseTo(4, 6);
    expect(study?.vertexCount).toBe(4);
    expect(summary.rooms.find((room) => room.id === "living")?.vertexCount).toBe(4);
  });

  it("支持按面积降序与按名称排序", () => {
    const summary = summarizeRoomAreas(rooms, 0.01);
    expect(sortRoomAreas(summary.rooms, "area").map((room) => room.id)).toEqual(["living", "bedroom", "study"]);
    const names = sortRoomAreas(summary.rooms, "name").map((room) => room.name);
    expect(names).toHaveLength(3);
    expect(names[0].localeCompare(names[1], "zh-Hans-CN")).toBeLessThanOrEqual(0);
  });
});
