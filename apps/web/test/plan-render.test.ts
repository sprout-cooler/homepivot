import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  doorGeometry,
  floorKindForRoom,
  gridPlan,
  normalizeSpans,
  roomDimensionLabel,
  scaleBarPlan,
  solidSpans,
  wallPoint,
  wallQuad,
  wallThicknessFor,
  windowGeometry
} from "../src/plan-render";

const wall = {
  a: { x: 0, y: 0 },
  b: { x: 100, y: 0 },
  normal: { x: 0, y: -1 },
  length: 100
};

describe("2D 墙体几何", () => {
  it("沿墙局部坐标按法向量偏移", () => {
    expect(wallPoint(wall, 25, 4)).toEqual({ x: 25, y: -4 });
    expect(wallPoint(wall, 100, -3)).toEqual({ x: 100, y: 3 });
  });

  it("墙带四边形贴合中心线厚度", () => {
    const quad = wallQuad(wall, 12);
    expect(quad).toEqual([
      { x: 0, y: -6 },
      { x: 100, y: -6 },
      { x: 100, y: 6 },
      { x: 0, y: 6 }
    ]);
  });

  it("外墙端头外扩半个墙厚，普通墙不外扩", () => {
    const extended = wallQuad(wall, 12, undefined, true);
    expect(extended[0].x).toBe(-6);
    expect(extended[1].x).toBe(106);
    const plain = wallQuad(wall, 12, undefined, false);
    expect(plain[0].x).toBe(0);
  });

  it("按洞口切分墙带，只对靠端头的实体段外扩", () => {
    const quad = wallQuad(wall, 10, { u0: 0, u1: 40 }, true);
    expect(quad[0].x).toBe(-5);
    expect(quad[1].x).toBe(40);
  });

  it("洞口区间取整合并，实体段扣掉洞口", () => {
    expect(normalizeSpans(100, [{ u0: 60, u1: 40 }, { u0: 45, u1: 70 }])).toEqual([{ u0: 40, u1: 70 }]);
    expect(solidSpans(100, [{ u0: 40, u1: 60 }])).toEqual([{ u0: 0, u1: 40 }, { u0: 60, u1: 100 }]);
    expect(solidSpans(100, [{ u0: -10, u1: 8 }, { u0: 92, u1: 130 }])).toEqual([{ u0: 8, u1: 92 }]);
    expect(solidSpans(100, [])).toEqual([{ u0: 0, u1: 100 }]);
  });

  it("外墙与共享墙厚度一致，只保留下限", () => {
    expect(wallThicknessFor("exterior", 12)).toBe(12);
    expect(wallThicknessFor("shared", 12)).toBe(12);
    expect(wallThicknessFor("shared", 2)).toBe(2.5);
  });

  it("同一条墙在任何选择态下渲染属性完全相同", () => {
    const css = readFileSync("apps/web/src/styles.css", "utf8");
    // 墙带只有一条样式：不按墙角色派生共享墙配色，也没有选中态覆盖。
    expect(css).not.toContain("plan-wall-shared");
    expect(css).not.toContain("--plan-wall-shared");
    const wallRules = [...css.matchAll(/\.plan-wall\s*\{[^}]*\}/g)].map((match) => match[0]);
    expect(wallRules).toHaveLength(1);
    expect(wallRules[0]).toContain("fill: var(--plan-wall)");

    // 渲染层不给墙带换 class：外墙、共享墙、选中房间都走同一个 .plan-wall。
    const page = readFileSync("apps/web/src/pages/LayoutPage.tsx", "utf8");
    expect(page).toContain('className="plan-wall"');
    expect(page).not.toContain("plan-wall-shared");
    expect(page).not.toContain('wall.kind === "shared"');

    // 选中反馈只能落在房间内部的 .room-selected-ring 上。
    expect(css).toContain(".room-selected-ring");
    const selectedRule = css.split(".room-shape.selected")[1]?.split("}")[0] ?? "";
    expect(selectedRule).not.toContain("stroke-dasharray");
    expect(selectedRule).not.toContain("stroke-width");
  });
});

describe("门窗符号", () => {
  it("门扇停在打开位置，铰链侧决定门轴", () => {
    const start = doorGeometry(wall, 50, 20, 10, "start", "in");
    expect(start.leaf).toEqual({ x1: 40, y1: 0, x2: 40, y2: 20 });
    expect(start.arc.startsWith("M 60 0 A 20 20 0 0 1 40 20")).toBe(true);
    expect(start.jambs).toHaveLength(2);

    const end = doorGeometry(wall, 50, 20, 10, "end", "in");
    expect(end.leaf).toEqual({ x1: 60, y1: 0, x2: 60, y2: 20 });
    expect(end.arc.startsWith("M 40 0 A 20 20 0 0 0 60 20")).toBe(true);
  });

  it("开向由法向量方向决定，圆弧 sweep 随之翻转", () => {
    const inward = doorGeometry(wall, 50, 20, 10, "start", "in");
    const outward = doorGeometry(wall, 50, 20, 10, "start", "out");
    expect(inward.leaf.y2).toBe(20);
    expect(outward.leaf.y2).toBe(-20);
    expect(inward.arc).toContain("0 0 1 ");
    expect(outward.arc).toContain("0 0 0 ");
  });

  it("窗符号是两条玻璃线加两端窗框", () => {
    const glyph = windowGeometry(wall, 50, 20, 10);
    expect(glyph.glazing).toEqual([
      { x1: 40, y1: -2.1, x2: 60, y2: -2.1 },
      { x1: 40, y1: 2.1, x2: 60, y2: 2.1 }
    ]);
    expect(glyph.jambs[0]).toEqual({ x1: 40, y1: -5, x2: 40, y2: 5 });
    expect(glyph.jambs[1]).toEqual({ x1: 60, y1: -5, x2: 60, y2: 5 });
  });
});

describe("平面标注与比例", () => {
  it("网格步长按标定挑到屏幕间距不小于 26px", () => {
    expect(gridPlan(0.01)).toEqual({ stepPx: 50, stepM: 0.5 });
    expect(gridPlan(0.1)).toEqual({ stepPx: 50, stepM: 5 });
    expect(gridPlan(null)).toEqual({ stepPx: 40, stepM: null });
    expect(gridPlan(0)).toEqual({ stepPx: 40, stepM: null });
  });

  it("房间尺寸标注只在已标定的矩形房间出现", () => {
    expect(roomDimensionLabel({ width: 440, height: 340 }, 0.01)).toBe("4.4 × 3.4 m");
    expect(roomDimensionLabel({ width: 440, height: 340 }, null)).toBeNull();
    expect(roomDimensionLabel({ width: 440, height: 340, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }, 0.01)).toBeNull();
  });

  it("比例尺挑最接近 92px 的整米档", () => {
    expect(scaleBarPlan(0.01)).toEqual({ label: "1 m", px: 100 });
    expect(scaleBarPlan(0.1)).toEqual({ label: "10 m", px: 100 });
    expect(scaleBarPlan(null)).toBeNull();
  });

  it("地面材质按房间名推断，dry 区域走木地板", () => {
    expect(floorKindForRoom("厨房")).toBe("tile");
    expect(floorKindForRoom("卫生间")).toBe("tile");
    expect(floorKindForRoom("客厅")).toBe("wood");
    expect(floorKindForRoom("")).toBe("wood");
  });
});
