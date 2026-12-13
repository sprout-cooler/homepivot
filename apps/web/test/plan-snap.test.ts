import { describe, expect, it } from "vitest";
import {
  collectSnapCandidates,
  dragReadout,
  snapPoint,
  snapToWallLine,
  wallDimensionChain
} from "../src/plan-snap";
import { buildLayoutWalls, type LayoutRoom } from "../../../packages/shared/src/index";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 0, y: 0, width: 200, height: 150 },
  { id: "bedroom", name: "卧室", x: 200, y: 0, width: 150, height: 150 }
];

const walls = buildLayoutWalls(rooms).walls;

describe("平面图吸附与读数", () => {
  it("墙角与墙端合并去重", () => {
    const candidates = collectSnapCandidates(rooms, walls);
    const keys = candidates.map((candidate) => `${candidate.x},${candidate.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(candidates).toContainEqual({ x: 200, y: 0, kind: "corner", label: "墙角" });
    expect(candidates.length).toBe(6);
  });

  it("阈值内吸附到最近墙角，超出阈值保持原值", () => {
    const candidates = collectSnapCandidates(rooms, walls);
    const snapped = snapPoint({ x: 196, y: 3 }, candidates, { thresholdPx: 10, metersPerPixel: 0.01 });
    expect(snapped.point).toEqual({ x: 200, y: 0 });
    expect(snapped.candidate?.label).toBe("墙角");
    expect(snapped.label).toContain("吸附墙角");
    expect(snapped.label).toContain("0.05 m");

    const free = snapPoint({ x: 120, y: 80 }, candidates, { thresholdPx: 10 });
    expect(free.point).toEqual({ x: 120, y: 80 });
    expect(free.candidate).toBeNull();
    expect(free.label).toBeNull();
  });

  it("新房间落点可以吸附到墙线上，闭合后与已有墙贴合", () => {
    const snapped = snapToWallLine({ x: 120, y: 6 }, walls, 10);
    expect(snapped).not.toBeNull();
    expect(snapped?.point).toEqual({ x: 120, y: 0 });
    expect(snapped?.t).toBeCloseTo(0.6, 6);
    expect(snapped?.label).toContain("吸附墙线");

    // 超出阈值不吸附；略过墙端时夹到端点。
    expect(snapToWallLine({ x: 120, y: 30 }, walls, 10)).toBeNull();
    const topWall = walls.find((wall) => wall.a.y === 0 && wall.b.y === 0 && Math.max(wall.a.x, wall.b.x) === 200);
    expect(topWall).toBeDefined();
    const beyond = snapToWallLine({ x: 205, y: 4 }, [topWall as (typeof walls)[number]], 10);
    expect(beyond?.point).toEqual({ x: 200, y: 0 });
  });

  it("拖动读数给出距离与顺时针角度", () => {
    const right = dragReadout({ x: 0, y: 0 }, { x: 100, y: 0 }, 0.01);
    expect(right.distancePx).toBeCloseTo(100, 6);
    expect(right.distanceM).toBeCloseTo(1, 6);
    expect(right.angleDeg).toBe(0);
    expect(right.label).toBe("1.00 m · 0°");

    const down = dragReadout({ x: 0, y: 0 }, { x: 0, y: 50 }, null);
    expect(down.angleDeg).toBe(90);
    expect(down.distanceM).toBeNull();
    expect(down.label).toBe("50 px · 90°");

    const left = dragReadout({ x: 10, y: 10 }, { x: 0, y: 10 }, 0.02);
    expect(left.angleDeg).toBe(180);
  });

  it("尺寸链跳过过短墙段并按标定输出米制长度", () => {
    const chain = wallDimensionChain(walls, 0.01);
    expect(chain.length).toBeGreaterThan(0);
    for (const dimension of chain) {
      expect(dimension.lengthPx).toBeGreaterThanOrEqual(24);
      expect(dimension.lengthM).not.toBeNull();
      expect(dimension.label).toMatch(/m$/);
      expect(dimension.angleDeg).toBeGreaterThanOrEqual(0);
      expect(dimension.angleDeg).toBeLessThan(360);
    }
    const horizontal = chain.find((dimension) => dimension.lengthPx === 200);
    expect(horizontal?.label).toBe("2.00 m");

    const empty = wallDimensionChain(walls, 0.01, 10000);
    expect(empty).toEqual([]);

    const pixels = wallDimensionChain(walls, null);
    expect(pixels.every((dimension) => dimension.lengthM === null)).toBe(true);
    expect(pixels[0].label).toMatch(/px$/);
  });
});
