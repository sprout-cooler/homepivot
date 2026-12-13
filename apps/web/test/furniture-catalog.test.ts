import { describe, expect, it } from "vitest";
import {
  FURNITURE_CATALOG,
  createLayoutFurniture,
  furnitureCatalogEntry,
  furnitureColor,
  furnitureCorners,
  furnitureGlyph,
  furnitureLabel,
  furniturePixels
} from "../src/furniture-catalog";

describe("程序化家具目录", () => {
  it("至少 20 种家具，种类唯一且尺寸有效", () => {
    expect(FURNITURE_CATALOG.length).toBeGreaterThanOrEqual(20);
    const kinds = new Set(FURNITURE_CATALOG.map((entry) => entry.kind));
    expect(kinds.size).toBe(FURNITURE_CATALOG.length);
    for (const entry of FURNITURE_CATALOG) {
      expect(entry.widthM).toBeGreaterThan(0.1);
      expect(entry.depthM).toBeGreaterThan(0.1);
      expect(entry.heightM).toBeGreaterThan(0.05);
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.color).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it("家具库包含「设备」分类，8 个设备类模型都有默认尺寸", () => {
    const devices = FURNITURE_CATALOG.filter((entry) => entry.group === "设备");
    expect(devices).toHaveLength(8);
    expect(devices.map((entry) => entry.label)).toEqual(
      expect.arrayContaining(["吸顶灯", "吊灯", "落地灯", "台灯", "壁挂空调", "柜式空调", "智能音箱", "回音壁"])
    );
  });

  it("米制尺寸按标定换算为画布像素，未标定时回退名义比例", () => {
    const bed = furniturePixels({ widthM: 1.6, depthM: 2 }, 0.02);
    expect(bed.width).toBeCloseTo(80, 6);
    expect(bed.depth).toBeCloseTo(100, 6);
    const fallback = furniturePixels({ widthM: 1.6, depthM: 2 }, null);
    expect(fallback.width).toBeCloseTo(80, 6);
    const tiny = furniturePixels({ widthM: 0.01, depthM: 0.01 }, 1);
    expect(tiny.width).toBeGreaterThanOrEqual(6);
  });

  it("旋转后角点围绕中心，90° 时宽深互换", () => {
    const corners = furnitureCorners({ x: 100, y: 100, widthM: 1, depthM: 2, rotation: 90 }, 0.02);
    expect(corners).toHaveLength(4);
    expect(corners).toContainEqual({ x: 150, y: 75 });
    expect(corners).toContainEqual({ x: 50, y: 125 });
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(100, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(50, 6);
  });

  it("每种家具都有可区分的 2D 符号细节", () => {
    for (const entry of FURNITURE_CATALOG) {
      const glyph = furnitureGlyph(entry.kind, 80, 60);
      expect(glyph.length).toBeGreaterThan(0);
      for (const shape of glyph) {
        if (shape.type === "rect") {
          expect(shape.width).toBeGreaterThan(0);
          expect(shape.height).toBeGreaterThan(0);
        }
        if (shape.type === "circle") {
          expect(shape.r).toBeGreaterThan(0);
        }
      }
    }
    expect(furnitureGlyph("plant", 40, 40).some((shape) => shape.type === "circle")).toBe(true);
    expect(furnitureGlyph("sofa", 80, 40)).not.toEqual(furnitureGlyph("bed", 80, 100));
  });

  it("颜色回落、标注与创建默认值一致", () => {
    const sofa = createLayoutFurniture("sofa", 120.456, 88.888);
    expect(sofa.kind).toBe("sofa");
    expect(sofa.widthM).toBe(furnitureCatalogEntry("sofa").widthM);
    expect(sofa.depthM).toBe(furnitureCatalogEntry("sofa").depthM);
    expect(sofa.rotation).toBe(0);
    expect(sofa.color).toBeNull();
    expect(sofa.x).toBeCloseTo(120.46, 2);
    expect(furnitureColor(sofa)).toBe(furnitureCatalogEntry("sofa").color);
    expect(furnitureColor({ kind: "sofa", color: "#12ab34" })).toBe("#12ab34");
    expect(furnitureColor({ kind: "sofa", color: "not-a-color" })).toBe(furnitureCatalogEntry("sofa").color);
    expect(furnitureLabel({ kind: "sofa", widthM: 2.1, depthM: 0.9, rotation: 90 })).toContain("沙发");
    expect(furnitureLabel({ kind: "sofa", widthM: 2.1, depthM: 0.9, rotation: 90 })).toContain("90°");
  });

  it("连续创建的家具 ID 不重复", () => {
    const ids = new Set(Array.from({ length: 20 }, () => createLayoutFurniture("chair", 10, 10).id));
    expect(ids.size).toBe(20);
  });
});
