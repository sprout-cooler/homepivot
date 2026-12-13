import { closestPointOnPolygonEdge } from "./room-editor";
import type { LayoutPoint, LayoutRoom } from "../../../packages/shared/src/index";

/**
 * 「加点」模式的落点计算：在所有房间的边线里找离光标最近的投影点。
 *
 * 只返回投影点与所属边，真正的插入、吸附与合法性校验交给
 * `insertPolygonVertex`，两者的阈值保持一致，预览与实际插入不会错位。
 */

/** 光标离墙线的最大距离（画布像素），超出视为没有瞄准任何墙边。 */
export const INSERT_MAX_DISTANCE = 28;

export interface InsertTarget {
  roomId: string;
  edgeIndex: number;
  /** 投影到边线上的点（未做网格吸附）。 */
  point: LayoutPoint;
  distance: number;
}

export function findInsertTarget(
  point: LayoutPoint,
  rooms: readonly LayoutRoom[],
  maxDistance = INSERT_MAX_DISTANCE
): InsertTarget | null {
  let best: InsertTarget | null = null;
  for (const room of rooms) {
    if (!Array.isArray(room.points) || room.points.length < 3) {
      continue;
    }
    const closest = closestPointOnPolygonEdge(room.points, point);
    if (!closest) {
      continue;
    }
    if (!best || closest.distance < best.distance) {
      best = {
        roomId: room.id,
        edgeIndex: closest.edgeIndex,
        point: closest.point,
        distance: closest.distance
      };
    }
  }
  if (!best || best.distance > maxDistance) {
    return null;
  }
  return best;
}
