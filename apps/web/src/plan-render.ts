import type { LayoutPoint, LayoutRoom, LayoutWall } from "../../../packages/shared/src/index";

/**
 * 2D 平面图的墙体与符号几何。
 *
 * 这里只做纯计算：墙带四边形、洞口切分、门扇圆弧、窗户玻璃线、米制网格与
 * 房间标注文本。LayoutPage 负责把它们画成 SVG，测试直接断言这些数值。
 */

export interface WallGeometrySource {
  a: LayoutPoint;
  b: LayoutPoint;
  normal: LayoutPoint;
  length: number;
}

export interface PlanSpan {
  u0: number;
  u1: number;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 沿墙局部坐标（u 为沿墙距离，offset 为沿法向量偏移）→ 画布坐标。 */
export function wallPoint(wall: WallGeometrySource, u: number, offset = 0): LayoutPoint {
  const length = wall.length || 1;
  const dx = (wall.b.x - wall.a.x) / length;
  const dy = (wall.b.y - wall.a.y) / length;
  return {
    x: round(wall.a.x + dx * u + wall.normal.x * offset),
    y: round(wall.a.y + dy * u + wall.normal.y * offset)
  };
}

/** 墙段 → 有厚度的墙带四边形；传入 span 时只取该区间（用于绕开洞口）。 */
export function wallQuad(
  wall: WallGeometrySource,
  thickness: number,
  span?: PlanSpan,
  extendEnds = false
): LayoutPoint[] {
  const half = Math.max(0.5, thickness / 2);
  let u0 = span ? Math.max(0, span.u0) : 0;
  let u1 = span ? Math.min(wall.length, span.u1) : wall.length;
  // 外墙两端各外扩半个墙厚，外侧转角才会闭合，不留缺口。
  if (extendEnds) {
    if (!span || span.u0 <= 0.5) {
      u0 -= half;
    }
    if (!span || span.u1 >= wall.length - 0.5) {
      u1 += half;
    }
  }
  return [
    wallPoint(wall, u0, half),
    wallPoint(wall, u1, half),
    wallPoint(wall, u1, -half),
    wallPoint(wall, u0, -half)
  ];
}

/** 洞口区间裁剪到墙长内并按起点排序；重叠区间合并，避免墙带出现负长度。 */
export function normalizeSpans(length: number, spans: readonly PlanSpan[]): PlanSpan[] {
  const clamped = spans
    .map((span) => ({
      u0: Math.max(0, Math.min(length, Math.min(span.u0, span.u1))),
      u1: Math.max(0, Math.min(length, Math.max(span.u0, span.u1)))
    }))
    .filter((span) => span.u1 - span.u0 > 0.5)
    .sort((left, right) => left.u0 - right.u0);
  const merged: PlanSpan[] = [];
  for (const span of clamped) {
    const last = merged[merged.length - 1];
    if (last && span.u0 <= last.u1 + 0.5) {
      last.u1 = Math.max(last.u1, span.u1);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

/** 从整段墙里扣掉洞口，得到仍需绘制的实体墙段。 */
export function solidSpans(length: number, spans: readonly PlanSpan[]): PlanSpan[] {
  const gaps = normalizeSpans(length, spans);
  const solids: PlanSpan[] = [];
  let cursor = 0;
  for (const gap of gaps) {
    if (gap.u0 - cursor > 0.5) {
      solids.push({ u0: cursor, u1: gap.u0 });
    }
    cursor = Math.max(cursor, gap.u1);
  }
  if (length - cursor > 0.5) {
    solids.push({ u0: cursor, u1: length });
  }
  return solids;
}

/** 外墙按墙厚，内墙（共享墙）按 0.62 倍，视觉上有主次但不抢戏。 */
export function wallThicknessFor(kind: LayoutWall["kind"], exteriorPx: number): number {
  return Math.max(2.5, kind === "shared" ? exteriorPx * 0.62 : exteriorPx);
}

export interface GlyphLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface DoorGeometry {
  leaf: GlyphLine;
  arc: string;
  jambs: GlyphLine[];
}

/** 门符号：门扇停在 90° 打开位置，圆弧从关闭位置扫到门扇。 */
export function doorGeometry(
  wall: WallGeometrySource,
  centerU: number,
  width: number,
  thickness: number,
  hinge: "start" | "end" = "start",
  swing: "in" | "out" = "in"
): DoorGeometry {
  const half = width / 2;
  const hingeU = hinge === "end" ? centerU + half : centerU - half;
  const otherU = hinge === "end" ? centerU - half : centerU + half;
  const origin = wallPoint(wall, hingeU);
  const closed = wallPoint(wall, otherU);
  const sign = swing === "out" ? 1 : -1;
  const open = {
    x: round(origin.x + wall.normal.x * width * sign),
    y: round(origin.y + wall.normal.y * width * sign)
  };
  const halfT = Math.max(0.5, thickness / 2);
  const jambAt = (u: number): GlyphLine => {
    const from = wallPoint(wall, u, halfT);
    const to = wallPoint(wall, u, -halfT);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  };
  const cross = (closed.x - origin.x) * (open.y - origin.y) - (closed.y - origin.y) * (open.x - origin.x);
  const sweep = cross > 0 ? 1 : 0;
  return {
    leaf: { x1: origin.x, y1: origin.y, x2: open.x, y2: open.y },
    arc: `M ${closed.x} ${closed.y} A ${round(width)} ${round(width)} 0 0 ${sweep} ${open.x} ${open.y}`,
    jambs: [jambAt(hingeU), jambAt(otherU)]
  };
}

export interface WindowGeometry {
  glazing: GlyphLine[];
  jambs: GlyphLine[];
}

/** 窗符号：两条玻璃线 + 两端窗框横档，落在墙体缺口里。 */
export function windowGeometry(
  wall: WallGeometrySource,
  centerU: number,
  width: number,
  thickness: number
): WindowGeometry {
  const half = width / 2;
  const halfT = Math.max(0.5, thickness / 2);
  const offsets = [halfT * 0.42, -halfT * 0.42];
  const glazing = offsets.map((offset) => {
    const from = wallPoint(wall, centerU - half, offset);
    const to = wallPoint(wall, centerU + half, offset);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  });
  const jambAt = (u: number): GlyphLine => {
    const from = wallPoint(wall, u, halfT);
    const to = wallPoint(wall, u, -halfT);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  };
  return { glazing, jambs: [jambAt(centerU - half), jambAt(centerU + half)] };
}

/** 米制网格：步长从 0.5/1/2/5 米里挑，保证屏幕间距不小于 26px。 */
export function gridPlan(metersPerPixel: number | null): { stepPx: number; stepM: number | null } {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return { stepPx: 40, stepM: null };
  }
  for (const stepM of [0.5, 1, 2, 5, 10, 20]) {
    const stepPx = stepM / metersPerPixel;
    if (stepPx >= 26) {
      return { stepPx: Math.round(stepPx), stepM };
    }
  }
  return { stepPx: 40, stepM: null };
}

const TILE_ROOMS = /厨|卫|浴|阳台|洗衣|家政/;

/** 按房间名推断地面材质，仅用于 2D 纹理层次，不写入数据结构。 */
export function floorKindForRoom(name: string): "wood" | "tile" {
  return TILE_ROOMS.test(name || "") ? "tile" : "wood";
}

/** 矩形房间的尺寸标注；自由形状没有统一宽深，返回 null。 */
export function roomDimensionLabel(room: Pick<LayoutRoom, "width" | "height" | "points">, metersPerPixel: number | null): string | null {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return null;
  }
  if (Array.isArray(room.points) && room.points.length >= 3) {
    return null;
  }
  const widthM = room.width * metersPerPixel;
  const depthM = room.height * metersPerPixel;
  if (widthM < 0.2 || depthM < 0.2) {
    return null;
  }
  return `${widthM.toFixed(1)} × ${depthM.toFixed(1)} m`;
}

/** 比例尺挑 1/5/10 米里屏幕长度最合适的一档。 */
export function scaleBarPlan(metersPerPixel: number | null, targetPx = 92): { label: string; px: number } | null {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return null;
  }
  let best: { label: string; px: number } | null = null;
  for (const meters of [1, 2, 5, 10, 20]) {
    const px = meters / metersPerPixel;
    if (!best || Math.abs(px - targetPx) < Math.abs(best.px - targetPx)) {
      best = { label: `${meters} m`, px: Math.round(px) };
    }
  }
  return best;
}
