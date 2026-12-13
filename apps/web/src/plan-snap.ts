import { roomOutline, type LayoutPoint, type LayoutRoom, type LayoutWall } from "../../../packages/shared/src/index";

/**
 * 2D 平面图的吸附、拖动读数与墙体尺寸链。
 *
 * 全部是纯几何函数：LayoutPage 只负责把结果画成 SVG，测试直接断言数值，
 * 避免把吸附容差和角度换算散落在组件里。
 */

export interface SnapCandidate {
  x: number;
  y: number;
  kind: "corner" | "wall-end";
  label: string;
}

function keyOf(point: LayoutPoint): string {
  return `${Math.round(point.x * 10) / 10},${Math.round(point.y * 10) / 10}`;
}

/**
 * 收集吸附点：房间轮廓顶点（墙角）与派生墙端点。
 * 墙体由房间派生，两端通常与墙角重合，这里按量化坐标去重。
 */
export function collectSnapCandidates(
  rooms: readonly LayoutRoom[],
  walls: readonly LayoutWall[]
): SnapCandidate[] {
  const seen = new Map<string, SnapCandidate>();
  for (const room of rooms) {
    for (const point of roomOutline(room)) {
      const key = keyOf(point);
      if (!seen.has(key)) {
        seen.set(key, { x: point.x, y: point.y, kind: "corner", label: "墙角" });
      }
    }
  }
  for (const wall of walls) {
    for (const point of [wall.a, wall.b]) {
      const key = keyOf(point);
      if (!seen.has(key)) {
        seen.set(key, { x: point.x, y: point.y, kind: "wall-end", label: "墙端" });
      }
    }
  }
  return [...seen.values()];
}

export interface SnapOptions {
  /** 吸附半径（画布像素）。 */
  thresholdPx?: number;
  metersPerPixel?: number | null;
}

export interface SnapResult {
  point: LayoutPoint;
  candidate: SnapCandidate | null;
  /** 命中吸附点后，从原始点到吸附点的距离（像素）。 */
  offsetPx: number;
  /** 展示文案，例如「吸附墙角 · 0.12 m」。 */
  label: string | null;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function formatMeters(pixels: number, metersPerPixel: number | null | undefined): string {
  if (typeof metersPerPixel !== "number" || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return `${Math.round(pixels)} px`;
  }
  return `${(pixels * metersPerPixel).toFixed(2)} m`;
}

/** 就近吸附；超出阈值时返回原始点。 */
export function snapPoint(
  point: LayoutPoint,
  candidates: readonly SnapCandidate[],
  options: SnapOptions = {}
): SnapResult {
  const threshold = options.thresholdPx ?? 10;
  let best: { candidate: SnapCandidate; distance: number } | null = null;
  for (const candidate of candidates) {
    const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
    if (distance > threshold) {
      continue;
    }
    if (!best || distance < best.distance) {
      best = { candidate, distance };
    }
  }
  if (!best) {
    return { point, candidate: null, offsetPx: 0, label: null };
  }
  return {
    point: { x: best.candidate.x, y: best.candidate.y },
    candidate: best.candidate,
    offsetPx: best.distance,
    label: `吸附${best.candidate.label} · ${formatMeters(best.distance, options.metersPerPixel)}`
  };
}

export interface WallLineSnap {
  wall: LayoutWall;
  /** 投影到墙线上的点（画布坐标）。 */
  point: LayoutPoint;
  /** 沿墙位置 0..1。 */
  t: number;
  distancePx: number;
  label: string;
}

/**
 * 吸附到最近的墙线：把点投影到墙段上，只有垂直距离在阈值内才算命中。
 * 新房间贴着已有墙绘制时靠它落点，闭合后两条边会精确重合、去重成共享墙。
 */
export function snapToWallLine(
  point: LayoutPoint,
  walls: readonly LayoutWall[],
  thresholdPx = 10
): WallLineSnap | null {
  let best: WallLineSnap | null = null;
  for (const wall of walls) {
    if (wall.length <= 1e-6) {
      continue;
    }
    const dx = wall.b.x - wall.a.x;
    const dy = wall.b.y - wall.a.y;
    const raw = ((point.x - wall.a.x) * dx + (point.y - wall.a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.min(1, Math.max(0, raw));
    const projected = { x: wall.a.x + dx * t, y: wall.a.y + dy * t };
    const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (distance > thresholdPx) {
      continue;
    }
    if (!best || distance < best.distancePx) {
      best = {
        wall,
        point: { x: Math.round(projected.x), y: Math.round(projected.y) },
        t,
        distancePx: distance,
        label: `吸附墙线 · ${Math.round(distance)} px`
      };
    }
  }
  return best;
}

export interface DragReadout {
  distancePx: number;
  distanceM: number | null;
  angleDeg: number;
  label: string;
}

/** 拖动起点 → 当前点的距离与角度读数；角度以画布右方为 0°、顺时针为正。 */
export function dragReadout(
  from: LayoutPoint,
  to: LayoutPoint,
  metersPerPixel: number | null | undefined
): DragReadout {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distancePx = Math.hypot(dx, dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const angleDeg = Math.round(((angle % 360) + 360) % 360);
  const distanceM = typeof metersPerPixel === "number" && Number.isFinite(metersPerPixel) && metersPerPixel > 0
    ? distancePx * metersPerPixel
    : null;
  const lengthText = distanceM === null ? `${Math.round(distancePx)} px` : `${distanceM.toFixed(2)} m`;
  return {
    distancePx,
    distanceM,
    angleDeg,
    label: `${lengthText} · ${angleDeg}°`
  };
}

export interface WallDimension {
  wallId: string;
  from: LayoutPoint;
  to: LayoutPoint;
  mid: LayoutPoint;
  lengthPx: number;
  lengthM: number | null;
  angleDeg: number;
  label: string;
}

/**
 * 墙体逐段尺寸链：每段派生墙输出中点、长度（米）与角度。
 * 过短的碎段（默认 < 24px）不标注，避免门窗切分后的墙帽上堆满数字。
 */
export function wallDimensionChain(
  walls: readonly LayoutWall[],
  metersPerPixel: number | null | undefined,
  minPx = 24
): WallDimension[] {
  const calibrated = typeof metersPerPixel === "number" && Number.isFinite(metersPerPixel) && metersPerPixel > 0;
  return walls
    .filter((wall) => wall.length >= minPx)
    .map((wall) => {
      const lengthM = calibrated ? wall.length * (metersPerPixel as number) : null;
      const angle = (Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x) * 180) / Math.PI;
      const angleDeg = Math.round(((angle % 360) + 360) % 360);
      return {
        wallId: wall.id,
        from: { ...wall.a },
        to: { ...wall.b },
        mid: { x: round((wall.a.x + wall.b.x) / 2), y: round((wall.a.y + wall.b.y) / 2) },
        lengthPx: round(wall.length, 1),
        lengthM: lengthM === null ? null : round(lengthM),
        angleDeg,
        label: lengthM === null ? `${Math.round(wall.length)} px` : `${lengthM.toFixed(2)} m`
      };
    });
}
