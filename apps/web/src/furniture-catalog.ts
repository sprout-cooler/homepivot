import {
  FALLBACK_METERS_PER_PIXEL,
  type LayoutFurniture,
  type LayoutFurnitureKind
} from "../../../packages/shared/src/index";

/**
 * 程序化家具目录与 2D 符号几何。
 *
 * 家具只保存「种类 + 中心点 + 米制尺寸 + 朝向 + 颜色」，2D 符号和 3D 体块都由
 * 这里派生。所有函数都是纯函数，测试直接断言目录完整性与像素换算结果。
 */

export interface FurnitureCatalogEntry {
  kind: LayoutFurnitureKind;
  label: string;
  /** 默认宽度（米），沿家具朝向。 */
  widthM: number;
  /** 默认进深（米）。 */
  depthM: number;
  /** 3D 体块高度（米）。 */
  heightM: number;
  color: string;
  group: "休息" | "起居" | "餐厨" | "收纳" | "影音" | "点缀" | "设备";
}

export const FURNITURE_CATALOG: readonly FurnitureCatalogEntry[] = [
  { kind: "bed", label: "双人床", widthM: 1.6, depthM: 2, heightM: 0.5, color: "#9c8467", group: "休息" },
  { kind: "sofa", label: "沙发", widthM: 2.1, depthM: 0.9, heightM: 0.8, color: "#5c6d76", group: "休息" },
  { kind: "armchair", label: "单人沙发", widthM: 0.85, depthM: 0.85, heightM: 0.85, color: "#6d7d84", group: "休息" },
  { kind: "coffee-table", label: "茶几", widthM: 1.1, depthM: 0.6, heightM: 0.42, color: "#8a6a4a", group: "起居" },
  { kind: "tv", label: "电视柜", widthM: 1.2, depthM: 0.35, heightM: 0.6, color: "#4a4f5c", group: "影音" },
  { kind: "dining-table", label: "餐桌", widthM: 1.6, depthM: 0.9, heightM: 0.75, color: "#96724c", group: "餐厨" },
  { kind: "chair", label: "餐椅", widthM: 0.45, depthM: 0.5, heightM: 0.9, color: "#a07c53", group: "餐厨" },
  { kind: "desk", label: "书桌", widthM: 1.3, depthM: 0.65, heightM: 0.75, color: "#8d6a46", group: "起居" },
  { kind: "wardrobe", label: "衣柜", widthM: 1.8, depthM: 0.6, heightM: 2, color: "#6a5544", group: "收纳" },
  { kind: "cabinet", label: "边柜", widthM: 1, depthM: 0.45, heightM: 0.9, color: "#7d5f42", group: "收纳" },
  { kind: "fridge", label: "冰箱", widthM: 0.7, depthM: 0.7, heightM: 1.8, color: "#cdd6dc", group: "餐厨" },
  { kind: "plant", label: "绿植", widthM: 0.5, depthM: 0.5, heightM: 1.1, color: "#4f7a55", group: "点缀" },
  { kind: "ceiling-light", label: "吸顶灯", widthM: 0.5, depthM: 0.5, heightM: 0.12, color: "#e6dfd0", group: "设备" },
  { kind: "pendant-light", label: "吊灯", widthM: 0.45, depthM: 0.45, heightM: 0.65, color: "#d8c7a8", group: "设备" },
  { kind: "floor-lamp", label: "落地灯", widthM: 0.4, depthM: 0.4, heightM: 1.6, color: "#d5c9b5", group: "设备" },
  { kind: "table-lamp", label: "台灯", widthM: 0.25, depthM: 0.25, heightM: 0.5, color: "#d9cdb8", group: "设备" },
  { kind: "wall-ac", label: "壁挂空调", widthM: 0.9, depthM: 0.22, heightM: 0.3, color: "#e8eaec", group: "设备" },
  { kind: "floor-ac", label: "柜式空调", widthM: 0.5, depthM: 0.4, heightM: 1.8, color: "#dfe4e8", group: "设备" },
  { kind: "smart-speaker", label: "智能音箱", widthM: 0.16, depthM: 0.16, heightM: 0.24, color: "#7c8a94", group: "设备" },
  { kind: "soundbar", label: "回音壁", widthM: 1, depthM: 0.12, heightM: 0.1, color: "#4a5058", group: "设备" }
];

const CATALOG_BY_KIND = new Map(FURNITURE_CATALOG.map((entry) => [entry.kind, entry]));

export function furnitureCatalogEntry(kind: LayoutFurnitureKind): FurnitureCatalogEntry {
  return CATALOG_BY_KIND.get(kind) ?? FURNITURE_CATALOG[FURNITURE_CATALOG.length - 1];
}

/** 家具实际使用的颜色：自定义色优先，否则回落到种类默认色。 */
export function furnitureColor(item: Pick<LayoutFurniture, "kind" | "color">): string {
  return item.color && /^#[0-9a-fA-F]{6}$/.test(item.color)
    ? item.color
    : furnitureCatalogEntry(item.kind).color;
}

export function metersPerPixelOrFallback(metersPerPixel: number | null | undefined): number {
  return typeof metersPerPixel === "number" && Number.isFinite(metersPerPixel) && metersPerPixel > 0
    ? metersPerPixel
    : FALLBACK_METERS_PER_PIXEL;
}

export interface FurniturePixels {
  width: number;
  depth: number;
}

/** 米制尺寸 → 画布像素尺寸；未标定时使用名义比例。 */
export function furniturePixels(
  item: Pick<LayoutFurniture, "widthM" | "depthM">,
  metersPerPixel: number | null | undefined
): FurniturePixels {
  const mpp = metersPerPixelOrFallback(metersPerPixel);
  return {
    width: Math.max(6, item.widthM / mpp),
    depth: Math.max(6, item.depthM / mpp)
  };
}

/** 绕中心旋转后的四个角点，用于吸附、碰撞提示与命中判断。 */
export function furnitureCorners(
  item: Pick<LayoutFurniture, "x" | "y" | "widthM" | "depthM" | "rotation">,
  metersPerPixel: number | null | undefined
): Array<{ x: number; y: number }> {
  const { width, depth } = furniturePixels(item, metersPerPixel);
  const angle = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  return [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth]
  ].map(([dx, dy]) => ({
    x: Math.round((item.x + dx * cos - dy * sin) * 100) / 100,
    y: Math.round((item.y + dx * sin + dy * cos) * 100) / 100
  }));
}

export type FurnitureGlyph =
  | { type: "rect"; x: number; y: number; width: number; height: number; rx: number; className: string }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; className: string }
  | { type: "circle"; cx: number; cy: number; r: number; className: string };

/**
 * 2D 家具符号细节。坐标以家具中心为原点、宽沿 x、进深沿 y；
 * 基础圆角矩形由外层统一绘制，这里只补充区分种类的线条。
 */
export function furnitureGlyph(kind: LayoutFurnitureKind, width: number, depth: number): FurnitureGlyph[] {
  const w = Math.max(6, width);
  const d = Math.max(6, depth);
  const halfW = w / 2;
  const halfD = d / 2;
  const soft = "furniture-detail";
  const strong = "furniture-detail-strong";
  switch (kind) {
    case "bed": {
      const pillowH = d * 0.16;
      const pillowD = d * 0.2;
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.3, x2: halfW, y2: -halfD + d * 0.3, className: strong },
        {
          type: "rect",
          x: -halfW + w * 0.08,
          y: -halfD + d * 0.06,
          width: w * 0.38,
          height: pillowD,
          rx: Math.min(6, pillowH),
          className: soft
        },
        {
          type: "rect",
          x: halfW - w * 0.08 - w * 0.38,
          y: -halfD + d * 0.06,
          width: w * 0.38,
          height: pillowD,
          rx: Math.min(6, pillowH),
          className: soft
        }
      ];
    }
    case "sofa": {
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.26, x2: halfW, y2: -halfD + d * 0.26, className: strong },
        { type: "line", x1: 0, y1: -halfD + d * 0.26, x2: 0, y2: halfD, className: soft },
        { type: "line", x1: -halfW + w * 0.06, y1: halfD - d * 0.1, x2: -halfW + w * 0.06, y2: -halfD + d * 0.26, className: soft },
        { type: "line", x1: halfW - w * 0.06, y1: halfD - d * 0.1, x2: halfW - w * 0.06, y2: -halfD + d * 0.26, className: soft }
      ];
    }
    case "armchair": {
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.26, x2: halfW, y2: -halfD + d * 0.26, className: strong },
        { type: "line", x1: -halfW + w * 0.16, y1: -halfD + d * 0.26, x2: -halfW + w * 0.16, y2: halfD, className: soft },
        { type: "line", x1: halfW - w * 0.16, y1: -halfD + d * 0.26, x2: halfW - w * 0.16, y2: halfD, className: soft }
      ];
    }
    case "coffee-table":
    case "dining-table":
    case "desk": {
      return [
        {
          type: "rect",
          x: -halfW + w * 0.1,
          y: -halfD + d * 0.12,
          width: w * 0.8,
          height: d * 0.76,
          rx: 3,
          className: soft
        }
      ];
    }
    case "chair": {
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.22, x2: halfW, y2: -halfD + d * 0.22, className: strong },
        { type: "line", x1: -halfW + w * 0.1, y1: halfD - d * 0.16, x2: halfW - w * 0.1, y2: halfD - d * 0.16, className: soft }
      ];
    }
    case "wardrobe": {
      return [
        { type: "line", x1: 0, y1: -halfD, x2: 0, y2: halfD, className: strong },
        { type: "line", x1: -w * 0.06, y1: 0, x2: -w * 0.06, y2: d * 0.14, className: soft },
        { type: "line", x1: w * 0.06, y1: 0, x2: w * 0.06, y2: d * 0.14, className: soft }
      ];
    }
    case "cabinet": {
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.34, x2: halfW, y2: -halfD + d * 0.34, className: soft },
        { type: "line", x1: -halfW, y1: halfD - d * 0.34, x2: halfW, y2: halfD - d * 0.34, className: soft }
      ];
    }
    case "fridge": {
      return [
        { type: "line", x1: -halfW, y1: -halfD + d * 0.34, x2: halfW, y2: -halfD + d * 0.34, className: strong },
        { type: "line", x1: halfW - w * 0.14, y1: -halfD + d * 0.4, x2: halfW - w * 0.14, y2: halfD - d * 0.12, className: soft }
      ];
    }
    case "tv": {
      return [
        {
          type: "rect",
          x: -halfW + w * 0.04,
          y: -halfD + d * 0.18,
          width: w * 0.92,
          height: d * 0.64,
          rx: 2,
          className: "furniture-screen"
        }
      ];
    }
    case "plant": {
      return [
        { type: "circle", cx: 0, cy: 0, r: Math.min(w, d) * 0.3, className: strong },
        { type: "line", x1: 0, y1: 0, x2: -w * 0.22, y2: -d * 0.2, className: soft },
        { type: "line", x1: 0, y1: 0, x2: w * 0.2, y2: -d * 0.24, className: soft },
        { type: "line", x1: 0, y1: 0, x2: 0, y2: d * 0.26, className: soft }
      ];
    }
    case "ceiling-light": {
      const r = Math.min(w, d) * 0.34;
      return [
        { type: "circle", cx: 0, cy: 0, r, className: strong },
        { type: "circle", cx: 0, cy: 0, r: r * 0.46, className: soft }
      ];
    }
    case "pendant-light": {
      const r = Math.min(w, d) * 0.28;
      return [
        { type: "circle", cx: 0, cy: 0, r, className: strong },
        { type: "line", x1: 0, y1: -r, x2: 0, y2: -d * 0.46, className: soft },
        { type: "line", x1: -r * 0.5, y1: r * 0.86, x2: r * 0.5, y2: r * 0.86, className: soft }
      ];
    }
    case "floor-lamp": {
      const r = Math.min(w, d) * 0.3;
      return [
        { type: "circle", cx: 0, cy: 0, r, className: strong },
        { type: "circle", cx: 0, cy: 0, r: r * 0.4, className: soft }
      ];
    }
    case "table-lamp": {
      const r = Math.min(w, d) * 0.3;
      return [
        { type: "circle", cx: 0, cy: 0, r, className: strong },
        { type: "line", x1: -r * 0.6, y1: -r * 0.6, x2: r * 0.6, y2: r * 0.6, className: soft }
      ];
    }
    case "wall-ac":
    case "floor-ac": {
      const ventY = kind === "wall-ac" ? d * 0.18 : d * 0.12;
      return [
        {
          type: "rect",
          x: -halfW + w * 0.08,
          y: -halfD + d * 0.1,
          width: w * 0.84,
          height: d * 0.8,
          rx: 2,
          className: soft
        },
        { type: "line", x1: -halfW + w * 0.16, y1: ventY, x2: halfW - w * 0.16, y2: ventY, className: strong },
        { type: "line", x1: -halfW + w * 0.16, y1: ventY + d * 0.12, x2: halfW - w * 0.16, y2: ventY + d * 0.12, className: soft }
      ];
    }
    case "smart-speaker": {
      const r = Math.min(w, d) * 0.34;
      return [
        { type: "circle", cx: 0, cy: 0, r, className: strong },
        { type: "circle", cx: 0, cy: 0, r: r * 0.55, className: soft },
        { type: "line", x1: 0, y1: -r, x2: 0, y2: -r * 0.4, className: soft }
      ];
    }
    case "soundbar": {
      return [
        {
          type: "rect",
          x: -halfW + w * 0.04,
          y: -halfD + d * 0.12,
          width: w * 0.92,
          height: d * 0.76,
          rx: 3,
          className: soft
        },
        { type: "circle", cx: -w * 0.28, cy: 0, r: Math.min(d * 0.26, w * 0.06), className: strong },
        { type: "circle", cx: w * 0.28, cy: 0, r: Math.min(d * 0.26, w * 0.06), className: strong }
      ];
    }
    default:
      return [];
  }
}

/** 家具标注：种类名 + 米制尺寸，用于 2D 悬浮提示。 */
export function furnitureLabel(item: Pick<LayoutFurniture, "kind" | "widthM" | "depthM" | "rotation">): string {
  const entry = furnitureCatalogEntry(item.kind);
  const rotation = Math.round(item.rotation);
  const angle = rotation === 0 ? "" : ` · ${rotation}°`;
  return `${entry.label} ${item.widthM.toFixed(2)}×${item.depthM.toFixed(2)} m${angle}`;
}

let furnitureSequence = 0;

/** 按目录默认值创建一件家具；id 只在本地生成，服务端会再次校验。 */
export function createLayoutFurniture(
  kind: LayoutFurnitureKind,
  x: number,
  y: number,
  overrides: Partial<Pick<LayoutFurniture, "widthM" | "depthM" | "rotation" | "color">> = {}
): LayoutFurniture {
  const entry = furnitureCatalogEntry(kind);
  furnitureSequence = (furnitureSequence + 1) % 10000;
  return {
    id: `furniture-${Date.now().toString(36)}-${furnitureSequence.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    widthM: overrides.widthM ?? entry.widthM,
    depthM: overrides.depthM ?? entry.depthM,
    rotation: overrides.rotation ?? 0,
    color: overrides.color ?? null,
    updatedAt: new Date().toISOString()
  };
}
