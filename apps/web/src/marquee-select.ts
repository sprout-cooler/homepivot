import { roomOutline, type LayoutPoint, type LayoutRoom } from "../../../packages/shared/src/index";

/**
 * 拖框选点的纯几何与手势判定。
 *
 * 框选只改 UI 选择态（墙节点 ID），不写布局、不进撤销栈；
 * 这里把阈值、容差与模式互斥集中成可测函数，组件只负责事件接线。
 */

/** 移动小于该距离视为点击，而不是框选。 */
export const MARQUEE_CLICK_THRESHOLD = 4;
/** 顶点落在框内或距框边不超过该距离即命中。 */
export const MARQUEE_EDGE_TOLERANCE = 6;

export interface MarqueeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MarqueeGestureInput {
  hasImage: boolean;
  imageLocked: boolean;
  drawing: boolean;
  insertMode: boolean;
  calibrating: boolean;
}

export interface ImageDragInput {
  locked: boolean;
  isAdmin: boolean;
  calibrating: boolean;
  drawing: boolean;
  insertMode: boolean;
}

/** 拖框只在未按到可交互对象、底图已锁定（或没有底图）且不在其它模式时生效。 */
export function canStartMarquee(input: MarqueeGestureInput): boolean {
  if (input.drawing || input.insertMode || input.calibrating) {
    return false;
  }
  // 有底图且未锁定：空白处按下要拖动底图，不能抢成框选；没有底图时没有冲突。
  return !input.hasImage || input.imageLocked;
}

/** 底图是否响应拖动 / 缩放：锁定或处于其它模式时一律不响应。 */
export function imageDragEnabled(input: ImageDragInput): boolean {
  if (!input.isAdmin || input.calibrating || input.drawing || input.insertMode) {
    return false;
  }
  return !input.locked;
}

export function isMarqueeDrag(start: LayoutPoint, current: LayoutPoint): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= MARQUEE_CLICK_THRESHOLD;
}

export function marqueeBoxFromPoints(start: LayoutPoint, current: LayoutPoint): MarqueeBox {
  return {
    x: Math.min(start.x, current.x),
    y: Math.min(start.y, current.y),
    width: Math.abs(current.x - start.x),
    height: Math.abs(current.y - start.y)
  };
}

/** 顶点落在框内或距框边不超过容差都算命中。 */
export function marqueeContainsVertex(
  box: MarqueeBox,
  point: LayoutPoint,
  tolerance = MARQUEE_EDGE_TOLERANCE
): boolean {
  return point.x >= box.x - tolerance
    && point.x <= box.x + box.width + tolerance
    && point.y >= box.y - tolerance
    && point.y <= box.y + box.height + tolerance;
}

/**
 * 框内命中的墙节点 ID；同一节点被多个房间引用时只保留一次。
 * resolveNodeId 返回 null 表示该顶点尚未挂到墙图，不参与合并选择。
 */
export function marqueeVertexHits(
  box: MarqueeBox,
  rooms: readonly LayoutRoom[],
  resolveNodeId: (room: LayoutRoom, index: number) => string | null,
  tolerance = MARQUEE_EDGE_TOLERANCE
): string[] {
  const hits = new Set<string>();
  for (const room of rooms) {
    const outline = roomOutline(room);
    outline.forEach((point, index) => {
      if (!marqueeContainsVertex(box, point, tolerance)) {
        return;
      }
      const nodeId = resolveNodeId(room, index);
      if (nodeId) {
        hits.add(nodeId);
      }
    });
  }
  return [...hits];
}

/** Shift 拖动为追加选择，否则用本次命中替换已有选择。 */
export function applyMarqueeSelection(
  current: readonly string[],
  hits: readonly string[],
  additive: boolean
): string[] {
  if (!additive) {
    return [...new Set(hits)];
  }
  return [...new Set([...current, ...hits])];
}
