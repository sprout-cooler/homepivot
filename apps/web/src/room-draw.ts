import {
  isSimplePolygon,
  pointInRoom,
  roomBounds,
  roomOutline,
  type LayoutPoint,
  type LayoutRoom,
  type LayoutWall
} from "../../../packages/shared/src/index";
import { snapPoint, snapToWallLine, type SnapCandidate, type SnapOptions } from "./plan-snap";

/**
 * 点连线绘制房间的纯几何逻辑。
 *
 * 绘制过程中每一步都要能回答「这个点落在哪」「现在能不能闭合」：
 * 前者复用平面图吸附（墙角、墙端、墙线），后者在这里做退化、自交与重叠校验。
 * 与 DOM 解耦，方便直接对拒绝条件写单测。
 */

export const DRAFT_MIN_EDGE = 12;
export const DRAFT_MIN_AREA = 400;
/** 点击落点与首点的距离小于该值即视为闭合。 */
export const DRAFT_CLOSE_RADIUS = 16;

export interface DraftSnapResult {
  point: LayoutPoint;
  /** 吸附文案；没有命中时为 null。 */
  label: string | null;
}

/**
 * 绘制落点吸附：优先吸墙角 / 墙端（这样新房间与已有房间共用节点），
 * 其次吸到墙线上（贴着已有墙画，闭合后自动去重成共享墙），最后用原始点。
 */
export function snapDraftPoint(
  point: LayoutPoint,
  candidates: readonly SnapCandidate[],
  walls: readonly LayoutWall[],
  options: SnapOptions = {}
): DraftSnapResult {
  const vertex = snapPoint(point, candidates, options);
  if (vertex.candidate) {
    return { point: vertex.point, label: vertex.label };
  }
  const wall = snapToWallLine(point, walls, options.thresholdPx ?? 10);
  if (wall) {
    return { point: wall.point, label: wall.label };
  }
  return { point, label: null };
}

export type DraftIssueCode = "too-few" | "degenerate" | "self-intersect" | "overlap" | "ok";

export interface DraftCheck {
  ok: boolean;
  code: DraftIssueCode;
  message: string;
}

const OK: DraftCheck = { ok: true, code: "ok", message: "" };

function distance(a: LayoutPoint, b: LayoutPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function polygonArea(points: readonly LayoutPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

/** 严格在多边形内部：落在边线上的点不算，避免「贴着墙画」被误判为重叠。 */
function strictlyInsidePolygon(point: LayoutPoint, polygon: readonly LayoutPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const current = polygon[index];
    const last = polygon[previous];
    if (pointOnSegment(point, last, current)) {
      return false;
    }
    const intersects = (current.y > point.y) !== (last.y > point.y)
      && point.x < ((last.x - current.x) * (point.y - current.y)) / (last.y - current.y) + current.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function pointOnSegment(point: LayoutPoint, start: LayoutPoint, end: LayoutPoint, epsilon = 1e-6): boolean {
  const cross = (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
  if (Math.abs(cross) > epsilon * Math.max(1, distance(start, end))) {
    return false;
  }
  const dot = (point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y);
  if (dot < -epsilon) {
    return false;
  }
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  return dot <= lengthSquared + epsilon;
}

function orientation(a: LayoutPoint, b: LayoutPoint, c: LayoutPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/**
 * 两条线段是否真正交叉（交点落在两条线段内部）。
 * 共线贴合与端点相接都不算交叉——相邻房间共用一面墙正是这种情况。
 */
function segmentsCross(a: LayoutPoint, b: LayoutPoint, c: LayoutPoint, d: LayoutPoint): boolean {
  const first = orientation(a, b, c);
  const second = orientation(a, b, d);
  const third = orientation(c, d, a);
  const fourth = orientation(c, d, b);
  return first * second < 0 && third * fourth < 0;
}

function overlapsRoom(points: readonly LayoutPoint[], room: LayoutRoom): boolean {
  const outline = roomOutline(room);
  if (outline.length < 3) {
    return false;
  }
  // 顶点落入对方内部：任一侧即可判定存在面积重叠。
  if (points.some((point) => strictlyInsidePolygon(point, outline) || strictlyInsideRoom(point, room))) {
    return true;
  }
  if (outline.some((point) => strictlyInsidePolygon(point, points))) {
    return true;
  }
  for (let first = 0; first < points.length; first += 1) {
    const a = points[first];
    const b = points[(first + 1) % points.length];
    for (let second = 0; second < outline.length; second += 1) {
      const c = outline[second];
      const d = outline[(second + 1) % outline.length];
      if (segmentsCross(a, b, c, d)) {
        return true;
      }
    }
  }
  return false;
}

/** 房间内部且离边线有距离，避免共用墙上的点被判成重叠。 */
function strictlyInsideRoom(point: LayoutPoint, room: LayoutRoom): boolean {
  if (!pointInRoom(point, room)) {
    return false;
  }
  const outline = roomOutline(room);
  return !outline.some((start, index) => pointOnSegment(point, start, outline[(index + 1) % outline.length]));
}

/**
 * 闭合前校验：点数、退化边、自交、与已有房间重叠。
 * 重叠单独返回，界面据此提示「不允许闭合」。
 */
export function checkDraftRoom(
  points: readonly LayoutPoint[],
  rooms: readonly LayoutRoom[]
): DraftCheck {
  if (points.length < 3) {
    return { ok: false, code: "too-few", message: "至少需要 3 个顶点才能闭合" };
  }
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    if (distance(current, next) < DRAFT_MIN_EDGE) {
      return {
        ok: false,
        code: "degenerate",
        message: `相邻顶点间距不能小于 ${DRAFT_MIN_EDGE} px`
      };
    }
  }
  if (polygonArea(points) < DRAFT_MIN_AREA) {
    return { ok: false, code: "degenerate", message: "围成的面积太小，请拉开顶点再闭合" };
  }
  if (!isSimplePolygon(points)) {
    return { ok: false, code: "self-intersect", message: "边线交叉，房间不能自交" };
  }
  for (const room of rooms) {
    if (overlapsRoom(points, room)) {
      return { ok: false, code: "overlap", message: `与房间「${room.name}」重叠，不允许闭合` };
    }
  }
  return OK;
}

/** 去掉结尾与首点重合的顶点（点回起点闭合时的容错）。 */
export function closeDraftPoints(points: readonly LayoutPoint[]): LayoutPoint[] {
  if (points.length < 2) {
    return points.map((point) => ({ ...point }));
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (distance(first, last) <= DRAFT_CLOSE_RADIUS) {
    return points.slice(0, -1).map((point) => ({ ...point }));
  }
  return points.map((point) => ({ ...point }));
}

/** 由草稿顶点生成房间（名称与包围盒由调用方补充）。 */
export function draftRoomShape(points: readonly LayoutPoint[]): {
  points: LayoutPoint[];
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const outline = closeDraftPoints(points);
  const bounds = roomBounds({ x: 0, y: 0, width: 0, height: 0, points: outline });
  return { points: outline, ...bounds };
}
