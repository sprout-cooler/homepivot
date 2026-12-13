/**
 * 2D 户型中房间矩形与多边形顶点的纯几何编辑。
 *
 * 拖动/缩放/顶点编辑都只做加法和夹取：坐标始终限制在画布内，并做最小尺寸、
 * 最小边长与简单多边形校验。与 DOM、SVG 解耦，便于直接对边界行为做单元测试。
 */

import { isSimplePolygon, type LayoutPoint } from "../../../packages/shared/src/index";

export interface RoomRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasBounds {
  width: number;
  height: number;
}

export type ResizeHandle = "nw" | "ne" | "sw" | "se";

export const MIN_ROOM_SIZE = 32;
export const MIN_POLYGON_EDGE = 12;
export const VERTEX_SNAP = 10;

export interface VertexEditOptions {
  bounds: CanvasBounds;
  /** 顶点吸附网格，默认 10 个画布单位。 */
  gridSize?: number;
  /** 相邻顶点最小间距，默认 12。 */
  minEdgeLength?: number;
  /** 与相邻顶点 x/y 对齐的容差，默认取网格的一半。 */
  alignThreshold?: number;
}

export interface PolygonEditResult {
  points: LayoutPoint[];
  error: string | null;
}

function copyPoints(points: readonly LayoutPoint[]): LayoutPoint[] {
  return points.map((point) => ({ x: point.x, y: point.y }));
}

function distance(a: LayoutPoint, b: LayoutPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function snapValue(value: number, gridSize: number): number {
  return gridSize > 0 ? Math.round(value / gridSize) * gridSize : Math.round(value);
}

/** 吸附到网格，并在容差内与相邻顶点对齐 x 或 y，减少手绘锯齿。 */
export function snapVertex(
  points: readonly LayoutPoint[],
  index: number,
  point: LayoutPoint,
  options: VertexEditOptions
): LayoutPoint {
  const gridSize = options.gridSize ?? VERTEX_SNAP;
  const threshold = options.alignThreshold ?? Math.max(4, gridSize / 2);
  let x = clamp(snapValue(point.x, gridSize), 0, options.bounds.width);
  let y = clamp(snapValue(point.y, gridSize), 0, options.bounds.height);
  const count = points.length;
  if (count >= 3 && index >= 0 && index < count) {
    const neighbors = [points[(index - 1 + count) % count], points[(index + 1) % count]];
    for (const neighbor of neighbors) {
      if (Math.abs(x - neighbor.x) <= threshold) {
        x = neighbor.x;
      }
      if (Math.abs(y - neighbor.y) <= threshold) {
        y = neighbor.y;
      }
    }
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** 移动一个顶点；自交、边长过短或越界时返回错误并保留原轮廓。 */
export function movePolygonVertex(
  points: readonly LayoutPoint[],
  index: number,
  point: LayoutPoint,
  options: VertexEditOptions
): PolygonEditResult {
  if (index < 0 || index >= points.length) {
    return { points: copyPoints(points), error: "顶点不存在" };
  }
  const candidate = snapVertex(points, index, point, options);
  const next = copyPoints(points);
  next[index] = candidate;
  const count = next.length;
  const previous = next[(index - 1 + count) % count];
  const following = next[(index + 1) % count];
  const minEdge = options.minEdgeLength ?? MIN_POLYGON_EDGE;
  if (distance(previous, candidate) < minEdge || distance(candidate, following) < minEdge) {
    return { points: copyPoints(points), error: `顶点间距不能小于 ${minEdge}` };
  }
  if (!isSimplePolygon(next)) {
    return { points: copyPoints(points), error: "移动后房间会自交，已回退到上一个合法位置" };
  }
  return { points: next, error: null };
}

export interface ClosestEdgePoint {
  edgeIndex: number;
  point: LayoutPoint;
  distance: number;
}

function closestPointOnSegment(point: LayoutPoint, start: LayoutPoint, end: LayoutPoint): LayoutPoint {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-9) {
    return { x: start.x, y: start.y };
  }
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return { x: start.x + dx * t, y: start.y + dy * t };
}

/** 找到距离点击位置最近的多边形边与投影点。 */
export function closestPointOnPolygonEdge(
  points: readonly LayoutPoint[],
  point: LayoutPoint
): ClosestEdgePoint | null {
  if (points.length < 3) {
    return null;
  }
  let best: ClosestEdgePoint | null = null;
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const projected = closestPointOnSegment(point, start, end);
    const candidateDistance = distance(point, projected);
    if (!best || candidateDistance < best.distance) {
      best = { edgeIndex: index, point: projected, distance: candidateDistance };
    }
  }
  return best;
}

/**
 * 在指定边上插入顶点。插入点始终落在墙线上（沿边方向按网格吸附），
 * 新点与已有顶点重合、离端点过近或插入后自交时返回错误。
 */
export function insertPolygonVertex(
  points: readonly LayoutPoint[],
  edgeIndex: number,
  point: LayoutPoint,
  options: VertexEditOptions
): PolygonEditResult & { index: number } {
  const count = points.length;
  if (edgeIndex < 0 || edgeIndex >= count) {
    return { points: copyPoints(points), error: "边不存在", index: -1 };
  }
  const start = points[edgeIndex];
  const end = points[(edgeIndex + 1) % count];
  const projected = closestPointOnSegment(point, start, end);
  const edgeLength = distance(start, end);
  const minEdge = options.minEdgeLength ?? MIN_POLYGON_EDGE;
  if (edgeLength < minEdge * 2) {
    return { points: copyPoints(points), error: `这条边太短，至少需要 ${minEdge * 2}`, index: -1 };
  }
  const gridSize = options.gridSize ?? VERTEX_SNAP;
  // 与已有顶点重合（共线重复点）直接拒绝，避免产生零长度边。
  if (points.some((item) => Math.hypot(item.x - projected.x, item.y - projected.y) < 0.5)) {
    return { points: copyPoints(points), error: "该位置已有顶点，不能重复插入", index: -1 };
  }
  // 吸附只作用在沿边方向：无论边是否轴对齐，插入点都不会离开墙线。
  const rawAlong = distance(start, projected);
  if (rawAlong < minEdge || rawAlong > edgeLength - minEdge) {
    return { points: copyPoints(points), error: `加点位置离端点太近，至少需要 ${minEdge}`, index: -1 };
  }
  const along = clamp(snapValue(rawAlong, gridSize), minEdge, edgeLength - minEdge);
  const ratio = along / edgeLength;
  const candidate: LayoutPoint = {
    x: Math.abs(end.x - start.x) <= 1e-6 ? start.x : start.x + (end.x - start.x) * ratio,
    y: Math.abs(end.y - start.y) <= 1e-6 ? start.y : start.y + (end.y - start.y) * ratio
  };
  if (distance(candidate, start) < minEdge || distance(candidate, end) < minEdge) {
    return { points: copyPoints(points), error: `加点位置离端点太近，至少需要 ${minEdge}`, index: -1 };
  }
  const next = [...copyPoints(points.slice(0, edgeIndex + 1)), candidate, ...copyPoints(points.slice(edgeIndex + 1))];
  if (!isSimplePolygon(next)) {
    return { points: copyPoints(points), error: "加点后房间会自交", index: -1 };
  }
  return { points: next, error: null, index: edgeIndex + 1 };
}

/** 删除一个顶点；至少保留 3 个顶点，且删除后不能出现短线或自交。 */
export function deletePolygonVertex(
  points: readonly LayoutPoint[],
  index: number,
  options: Pick<VertexEditOptions, "minEdgeLength">
): PolygonEditResult {
  const count = points.length;
  if (count <= 3) {
    return { points: copyPoints(points), error: "房间至少保留 3 个顶点" };
  }
  if (index < 0 || index >= count) {
    return { points: copyPoints(points), error: "顶点不存在" };
  }
  const previous = points[(index - 1 + count) % count];
  const following = points[(index + 1) % count];
  const minEdge = options.minEdgeLength ?? MIN_POLYGON_EDGE;
  if (distance(previous, following) < minEdge) {
    return { points: copyPoints(points), error: `删除后相邻顶点间距不能小于 ${minEdge}` };
  }
  const next = copyPoints(points).filter((_, currentIndex) => currentIndex !== index);
  if (!isSimplePolygon(next)) {
    return { points: copyPoints(points), error: "删除后房间会自交" };
  }
  return { points: next, error: null };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function boundSize(bounds: CanvasBounds, minSize: number): { minWidth: number; minHeight: number } {
  return {
    minWidth: Math.min(minSize, Math.max(0, bounds.width)),
    minHeight: Math.min(minSize, Math.max(0, bounds.height))
  };
}

/** 把任意输入矩形收进画布，并补足最小尺寸。 */
export function fitRoomRect(
  rect: RoomRect,
  bounds: CanvasBounds,
  minSize = MIN_ROOM_SIZE
): RoomRect {
  const { minWidth, minHeight } = boundSize(bounds, minSize);
  const width = clamp(rect.width, minWidth, bounds.width);
  const height = clamp(rect.height, minHeight, bounds.height);
  const x = clamp(rect.x, 0, bounds.width - width);
  const y = clamp(rect.y, 0, bounds.height - height);
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  };
}

/** 拖动房间：保持宽高不变，只平移并夹在画布内。 */
export function moveRoom(
  rect: RoomRect,
  bounds: CanvasBounds,
  dx: number,
  dy: number,
  minSize = MIN_ROOM_SIZE
): RoomRect {
  const start = fitRoomRect(rect, bounds, minSize);
  return fitRoomRect(
    { ...start, x: start.x + dx, y: start.y + dy },
    bounds,
    minSize
  );
}

/**
 * 拖角点缩放：对角固定，只移动被拖的角。
 * 左侧/上侧缩放时同时改变坐标与宽高，并保证不越过对边的最小尺寸。
 */
export function resizeRoom(
  rect: RoomRect,
  handle: ResizeHandle,
  bounds: CanvasBounds,
  dx: number,
  dy: number,
  minSize = MIN_ROOM_SIZE
): RoomRect {
  const start = fitRoomRect(rect, bounds, minSize);
  const { minWidth, minHeight } = boundSize(bounds, minSize);
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;

  if (handle.includes("w")) {
    left = clamp(start.x + dx, 0, right - minWidth);
  } else {
    right = clamp(right + dx, left + minWidth, bounds.width);
  }
  if (handle.includes("n")) {
    top = clamp(start.y + dy, 0, bottom - minHeight);
  } else {
    bottom = clamp(bottom + dy, top + minHeight, bounds.height);
  }

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top)
  };
}
