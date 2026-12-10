/**
 * 2D 户型中房间矩形的纯几何编辑。
 *
 * 拖动/缩放都只做加法和夹取：坐标始终限制在画布内，宽高不小于最小尺寸。
 * 与 DOM、SVG 解耦，便于直接对边界行为做单元测试。
 */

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
