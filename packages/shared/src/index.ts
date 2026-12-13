export type Role = "admin" | "member";

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  source: "session" | "gateway";
}

export interface UserAccount {
  id: string;
  username: string;
  role: Role;
  disabled: boolean;
  source: "local" | "gateway";
  createdAt: string;
}

export interface Entity {
  id: string;
  domain: string;
  name: string;
  area: string | null;
  state: string;
  attributes: Record<string, unknown>;
  updatedAt: string;
}

export type CommandStatus = "accepted" | "confirmed" | "rejected" | "failed" | "unconfirmed";

export interface CommandTicket {
  id: string;
  entityId: string;
  action: string;
  params: Record<string, unknown>;
  requestedBy: string;
  status: CommandStatus;
  detail: string;
  createdAt: string;
  updatedAt: string;
}

/** 家具库中的设备类模型；设备落点可手动指定其中一个来渲染。 */
export type LayoutDeviceModel =
  | "ceiling-light"
  | "pendant-light"
  | "floor-lamp"
  | "table-lamp"
  | "wall-ac"
  | "floor-ac"
  | "smart-speaker"
  | "soundbar";

export interface LayoutDevice {
  entityId: string;
  x: number;
  y: number;
  /** 手动指定的设备模型；null / 缺省表示按实体类型自动映射。 */
  model?: LayoutDeviceModel | null;
}

export interface LayoutPoint {
  x: number;
  y: number;
}

export interface LayoutRoom {
  id: string;
  name: string;
  /** 外接框；points 存在时由服务端按顶点重算，客户端不能伪造。 */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 自由形状顶点（绝对画布坐标，首尾不重复）；缺省或空数组表示矩形。 */
  points?: LayoutPoint[] | null;
  /** 边界墙段 ID（有序闭环）；存在时轮廓一律由墙图推导，points 只是水合结果。 */
  wallIds?: string[] | null;
}

export interface LayoutCalibrationPoint {
  x: number;
  y: number;
}

/** 2D 底图上的两点比例标定：两点之间的实际长度决定每像素对应的米数。 */
export interface LayoutCalibration {
  start: LayoutCalibrationPoint;
  end: LayoutCalibrationPoint;
  /** 两点之间的实际长度，单位米。 */
  lengthM: number;
  /** 每个画布像素对应的米数。 */
  metersPerPixel: number;
  updatedAt: string;
}

/** 布局数据格式：1 为矩形/多边形户型，2 起包含门窗洞口，3 起包含家具，4 起墙体独立持久化。 */
export const LAYOUT_FORMAT_OPENINGS = 2;
export const LAYOUT_FORMAT_FURNITURE = 3;
export const LAYOUT_FORMAT_WALLS = 4;
/** 布局能力标记：门窗洞口。旧前端保存时缺少该标记会被服务端拒绝，避免静默丢数据。 */
export const LAYOUT_FEATURE_OPENINGS = "openings";
/** 布局能力标记：程序化家具。旧前端保存时缺少该标记同样会被拒绝。 */
export const LAYOUT_FEATURE_FURNITURE = "furniture";
/** 布局能力标记：持久化墙图（墙节点 + 墙段）。 */
export const LAYOUT_FEATURE_WALLS = "walls";
export const DEFAULT_WALL_HEIGHT_M = 2.7;
export const DEFAULT_WALL_THICKNESS_M = 0.12;
/** 未标定时门窗换算使用的名义比例，保证 3D 仍能画出洞口。 */
export const FALLBACK_METERS_PER_PIXEL = 0.02;

export interface LayoutOpening {
  id: string;
  kind: "door" | "window";
  /** 所属派生墙 ID；墙图变化后按 anchor 重新就近挂载。 */
  wallId: string;
  /** 门窗中心在画布上的绝对坐标，用于墙图变化后重新锚定。 */
  anchor: LayoutPoint;
  /** 沿墙归一化位置 0–1。 */
  t: number;
  /** 洞口宽度（米）。 */
  widthM: number;
  /** 洞口高度（米）。 */
  heightM: number;
  /** 窗台离地高度（米）；门为 0。 */
  sillM: number;
  /** 门的铰链侧（沿墙方向起点/终点）。 */
  hinge?: "start" | "end";
  /** 门的开向：向房间内或向房间外。 */
  swing?: "in" | "out";
  updatedAt: string;
}

/** 程序化家具种类；2D 符号与 3D 体块共用这一份枚举。设备类模型同时用于设备落点。 */
export type LayoutFurnitureKind =
  | "bed"
  | "sofa"
  | "armchair"
  | "coffee-table"
  | "dining-table"
  | "chair"
  | "desk"
  | "wardrobe"
  | "cabinet"
  | "fridge"
  | "tv"
  | "plant"
  | LayoutDeviceModel;

export interface LayoutFurniture {
  id: string;
  kind: LayoutFurnitureKind;
  /** 家具中心点画布坐标。 */
  x: number;
  y: number;
  /** 沿家具朝向的宽度（米）。 */
  widthM: number;
  /** 进深（米）。 */
  depthM: number;
  /** 绕中心顺时针旋转角度（度，0–359）。 */
  rotation: number;
  /** 自定义颜色；null 表示使用种类默认色。 */
  color?: string | null;
  updatedAt: string;
}

export interface FloorLayout {
  id: string;
  name: string;
  /** 底图修订标识；null 表示未导入底图。实际文件由服务端持久化并通过接口读取。 */
  image: string | null;
  /** 底图不透明度，0–1。 */
  imageOpacity: number;
  /** 底图左上角在画布坐标系中的偏移。 */
  imageX: number;
  imageY: number;
  /** 底图缩放倍数。 */
  imageScale: number;
  /** 底图是否锁定；锁定后不可拖动、缩放，也不参与指针命中。 */
  imageLocked?: boolean;
  width: number;
  height: number;
  scale: number | null;
  /** 两点比例标定结果；null 表示尚未标定。 */
  calibration: LayoutCalibration | null;
  rooms: LayoutRoom[];
  devices: LayoutDevice[];
  /** 墙角节点；与 walls 一起构成唯一墙体几何。 */
  wallNodes?: LayoutWallNode[];
  /** 墙体（节点引用 + 两侧房间）；缺省表示旧版按房间轮廓派生。 */
  walls?: LayoutWallEdge[];
  /** 门窗洞口；缺省视为空数组。 */
  openings?: LayoutOpening[];
  /** 程序化家具；缺省视为空数组。 */
  furniture?: LayoutFurniture[];
  /** 墙高（米）；缺省按短边推算。 */
  wallHeightM?: number;
  /** 墙厚（米）；缺省 0.12。 */
  wallThicknessM?: number;
  /** 布局数据格式版本；缺省按 1 处理。 */
  layoutFormat?: number;
  /** 客户端声明的布局能力；服务端保存时据此校验。 */
  features?: string[];
  updatedAt: string;
}

/** 根据两点和实际长度计算比例标定，两点重合或长度非正时抛错。 */
export function createLayoutCalibration(
  start: LayoutCalibrationPoint,
  end: LayoutCalibrationPoint,
  lengthM: number
): LayoutCalibration {
  const points = [start, end];
  if (points.some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("比例标定的两个端点必须有效");
  }
  const pixelDistance = Math.hypot(end.x - start.x, end.y - start.y);
  if (!Number.isFinite(pixelDistance) || pixelDistance <= 0) {
    throw new Error("比例标定的两个端点不能重合");
  }
  if (!Number.isFinite(lengthM) || lengthM <= 0) {
    throw new Error("比例标定的实际长度必须大于 0");
  }
  return {
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
    lengthM,
    metersPerPixel: lengthM / pixelDistance,
    updatedAt: new Date().toISOString()
  };
}

const GEOMETRY_EPSILON = 1e-6;

function isFinitePoint(point: LayoutPoint | null | undefined): point is LayoutPoint {
  return Boolean(point) && Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

function samePoint(a: LayoutPoint, b: LayoutPoint, epsilon = GEOMETRY_EPSILON): boolean {
  return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon;
}

function pointKey(point: LayoutPoint): string {
  return `${Math.round(point.x / GEOMETRY_EPSILON)},${Math.round(point.y / GEOMETRY_EPSILON)}`;
}

function copyPoint(point: LayoutPoint): LayoutPoint {
  return { x: point.x, y: point.y };
}

function dedupePolygonPoints(input: readonly LayoutPoint[]): LayoutPoint[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const points: LayoutPoint[] = [];
  for (const point of input) {
    if (!isFinitePoint(point)) {
      throw new Error("多边形顶点必须是有限坐标");
    }
    if (points.length === 0 || !samePoint(points[points.length - 1], point)) {
      points.push(copyPoint(point));
    }
  }
  if (points.length > 1 && samePoint(points[0], points[points.length - 1])) {
    points.pop();
  }
  return points;
}

/**
 * 规范化多边形：去掉连续重复点和首尾重复点，再移除位于相邻两点之间、位于同一直线上的多余顶点。
 * 返回的顶点首尾不重复；顶点不足 3 个时抛错。
 */
export function normalizePolygon(input: readonly LayoutPoint[]): LayoutPoint[] {
  let points = dedupePolygonPoints(input);
  if (points.length < 3) {
    throw new Error("多边形至少需要 3 个顶点");
  }

  let guard = points.length + 1;
  while (points.length >= 3 && guard > 0) {
    guard -= 1;
    const next: LayoutPoint[] = [];
    let removed = false;
    for (let index = 0; index < points.length; index += 1) {
      const prev = points[(index - 1 + points.length) % points.length];
      const current = points[index];
      const following = points[(index + 1) % points.length];
      const baseX = following.x - prev.x;
      const baseY = following.y - prev.y;
      const baseLength = Math.hypot(baseX, baseY);
      if (baseLength <= GEOMETRY_EPSILON) {
        removed = true;
        continue;
      }
      const cross = (current.x - prev.x) * baseY - (current.y - prev.y) * baseX;
      const distance = Math.abs(cross) / baseLength;
      const dot = (current.x - prev.x) * (current.x - following.x)
        + (current.y - prev.y) * (current.y - following.y);
      if (distance <= GEOMETRY_EPSILON && dot <= 0) {
        removed = true;
        continue;
      }
      next.push(current);
    }
    if (!removed) {
      break;
    }
    points = next;
  }

  if (points.length < 3) {
    throw new Error("多边形至少需要 3 个有效顶点");
  }
  return points;
}

function polygonSignedArea(points: readonly LayoutPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

function pointOnSegment(point: LayoutPoint, start: LayoutPoint, end: LayoutPoint): boolean {
  const cross = (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
  if (Math.abs(cross) > GEOMETRY_EPSILON * 10) {
    return false;
  }
  const dot = (point.x - start.x) * (point.x - end.x) + (point.y - start.y) * (point.y - end.y);
  return dot <= GEOMETRY_EPSILON * 10;
}

function orientation(a: LayoutPoint, b: LayoutPoint, c: LayoutPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a: LayoutPoint, b: LayoutPoint, c: LayoutPoint, d: LayoutPoint): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) {
    return true;
  }
  if (Math.abs(o1) <= GEOMETRY_EPSILON && pointOnSegment(c, a, b)) return true;
  if (Math.abs(o2) <= GEOMETRY_EPSILON && pointOnSegment(d, a, b)) return true;
  if (Math.abs(o3) <= GEOMETRY_EPSILON && pointOnSegment(a, c, d)) return true;
  if (Math.abs(o4) <= GEOMETRY_EPSILON && pointOnSegment(b, c, d)) return true;
  return false;
}

/** 判断多边形是否为简单多边形：顶点有效、无自交、无重合顶点且面积大于 0。 */
export function isSimplePolygon(input: readonly LayoutPoint[]): boolean {
  let points: LayoutPoint[];
  try {
    points = dedupePolygonPoints(input);
  } catch {
    return false;
  }
  if (points.length < 3) {
    return false;
  }
  for (let index = 0; index < points.length; index += 1) {
    const next = points[(index + 1) % points.length];
    if (samePoint(points[index], next)) {
      return false;
    }
  }
  for (let first = 0; first < points.length; first += 1) {
    const firstEnd = points[(first + 1) % points.length];
    for (let second = first + 1; second < points.length; second += 1) {
      if (second === first || second === (first + 1) % points.length || first === (second + 1) % points.length) {
        continue;
      }
      const secondEnd = points[(second + 1) % points.length];
      if (segmentsIntersect(points[first], firstEnd, points[second], secondEnd)) {
        return false;
      }
    }
  }
  return Math.abs(polygonSignedArea(points)) > GEOMETRY_EPSILON;
}

/** 点是否落在房间内（矩形按外接框，自由形状按多边形）。 */
export function pointInRoom(point: LayoutPoint, room: Pick<LayoutRoom, "x" | "y" | "width" | "height" | "points">): boolean {
  if (!isFinitePoint(point)) {
    return false;
  }
  const points = room.points;
  if (Array.isArray(points) && points.length >= 3) {
    return pointInPolygon(point, points);
  }
  const right = room.x + room.width;
  const bottom = room.y + room.height;
  return point.x >= room.x - GEOMETRY_EPSILON
    && point.x <= right + GEOMETRY_EPSILON
    && point.y >= room.y - GEOMETRY_EPSILON
    && point.y <= bottom + GEOMETRY_EPSILON;
}

function pointInPolygon(point: LayoutPoint, polygon: readonly LayoutPoint[]): boolean {
  let inside = false;
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index];
    const end = polygon[(index + 1) % polygon.length];
    if (pointOnSegment(point, start, end)) {
      return true;
    }
    const crosses = (start.y > point.y) !== (end.y > point.y);
    if (crosses) {
      const x = (end.x - start.x) * (point.y - start.y) / (end.y - start.y) + start.x;
      if (point.x < x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** 房间轮廓顶点；矩形返回四个角点，自由形状返回保存的顶点。 */
export function roomOutline(room: Pick<LayoutRoom, "x" | "y" | "width" | "height" | "points">): LayoutPoint[] {
  if (Array.isArray(room.points) && room.points.length >= 3) {
    return room.points.map(copyPoint);
  }
  return [
    { x: room.x, y: room.y },
    { x: room.x + room.width, y: room.y },
    { x: room.x + room.width, y: room.y + room.height },
    { x: room.x, y: room.y + room.height }
  ];
}

/** 房间外接框；自由形状按全部顶点计算。 */
export function roomBounds(
  room: Pick<LayoutRoom, "x" | "y" | "width" | "height" | "points">
): { x: number; y: number; width: number; height: number } {
  const points = roomOutline(room);
  if (points.length === 0) {
    return { x: room.x, y: room.y, width: room.width, height: room.height };
  }
  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** 房间面积（平方米）。矩形和多边形统一使用鞋带公式，未标定时返回 null。 */
export function roomAreaSquareMeters(
  room: Pick<LayoutRoom, "width" | "height"> & Pick<Partial<LayoutRoom>, "x" | "y" | "points">,
  metersPerPixel: number | null | undefined
): number | null {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return null;
  }
  let area: number;
  if (Array.isArray(room.points) && room.points.length >= 3) {
    area = Math.abs(polygonSignedArea(room.points));
  } else {
    area = Math.abs(room.width * room.height);
  }
  return area * metersPerPixel * metersPerPixel;
}

export interface RoomAreaEntry {
  id: string;
  name: string;
  /** 房间面积（平方米）；估算模式下按名义比例换算。 */
  areaM2: number;
  /** 占全屋合计的比例 0–1；合计为 0 时为 0。 */
  share: number;
  vertexCount: number;
}

export interface RoomAreaSummary {
  /** 全屋合计（平方米）。 */
  totalM2: number;
  /** 是否已完成比例标定；false 时数值为估算。 */
  calibrated: boolean;
  /** 换算使用的米/像素。 */
  metersPerPixel: number;
  rooms: RoomAreaEntry[];
  /** 面积最大的房间，用于界面提示。 */
  largest: RoomAreaEntry | null;
}

/**
 * 按标定汇总全屋面积。
 *
 * 已标定时使用真实米/像素；未标定时回退到名义比例并标记 `calibrated: false`，
 * 由界面明确说明是估算并引导完成标定，避免把像素当米展示。
 */
export function summarizeRoomAreas(
  rooms: readonly LayoutRoom[],
  metersPerPixel: number | null | undefined
): RoomAreaSummary {
  const calibrated = typeof metersPerPixel === "number" && Number.isFinite(metersPerPixel) && metersPerPixel > 0;
  const mpp = calibrated ? (metersPerPixel as number) : FALLBACK_METERS_PER_PIXEL;
  const measured = rooms
    .map((room) => ({
      id: room.id,
      name: room.name,
      areaM2: roomAreaSquareMeters(room, mpp) ?? 0,
      vertexCount: Array.isArray(room.points) && room.points.length >= 3 ? room.points.length : 4
    }))
    .filter((entry) => entry.areaM2 > 0);
  const totalM2 = measured.reduce((sum, entry) => sum + entry.areaM2, 0);
  const entries: RoomAreaEntry[] = measured.map((entry) => ({
    ...entry,
    share: totalM2 > 0 ? entry.areaM2 / totalM2 : 0
  }));
  const largest = entries.reduce<RoomAreaEntry | null>(
    (best, entry) => (!best || entry.areaM2 > best.areaM2 ? entry : best),
    null
  );
  return { totalM2, calibrated, metersPerPixel: mpp, rooms: entries, largest };
}

/** 房间面积清单排序：面积从大到小或按名称本地化排序。 */
export function sortRoomAreas(
  entries: readonly RoomAreaEntry[],
  sort: "area" | "name"
): RoomAreaEntry[] {
  const copy = [...entries];
  if (sort === "name") {
    return copy.sort((left, right) => left.name.localeCompare(right.name, "zh-Hans-CN"));
  }
  return copy.sort((left, right) => right.areaM2 - left.areaM2 || left.name.localeCompare(right.name, "zh-Hans-CN"));
}

/** 房间标签内部点：质心在多边形内时用质心，否则回退到内部采样点。 */
export function roomLabelPoint(
  room: Pick<LayoutRoom, "x" | "y" | "width" | "height" | "points">
): LayoutPoint {
  const points = roomOutline(room);
  if (points.length < 3) {
    return { x: room.x + room.width / 2, y: room.y + room.height / 2 };
  }
  const centroid = polygonCentroid(points);
  if (pointInPolygon(centroid, points)) {
    return centroid;
  }
  const bounds = roomBounds({ ...room, points });
  const sampled = sampleInteriorPoint(points, bounds);
  return sampled ?? centroid;
}

function polygonCentroid(points: readonly LayoutPoint[]): LayoutPoint {
  let area2 = 0;
  let x = 0;
  let y = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const cross = current.x * next.y - next.x * current.y;
    area2 += cross;
    x += (current.x + next.x) * cross;
    y += (current.y + next.y) * cross;
  }
  if (Math.abs(area2) <= GEOMETRY_EPSILON) {
    const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 });
    return { x: sum.x / points.length, y: sum.y / points.length };
  }
  return { x: x / (3 * area2), y: y / (3 * area2) };
}

function sampleInteriorPoint(
  points: readonly LayoutPoint[],
  bounds: { x: number; y: number; width: number; height: number }
): LayoutPoint | null {
  const rows = 24;
  const candidates = new Set<number>();
  const centroid = polygonCentroid(points);
  candidates.add(centroid.y);
  candidates.add(bounds.y + bounds.height / 2);
  for (let row = 1; row < rows; row += 1) {
    candidates.add(bounds.y + (bounds.height * row) / rows);
  }
  for (const y of candidates) {
    const intersections: number[] = [];
    for (let index = 0; index < points.length; index += 1) {
      const start = points[index];
      const end = points[(index + 1) % points.length];
      if ((start.y > y) === (end.y > y)) {
        continue;
      }
      intersections.push((end.x - start.x) * (y - start.y) / (end.y - start.y) + start.x);
    }
    intersections.sort((a, b) => a - b);
    for (let index = 0; index + 1 < intersections.length; index += 2) {
      const midX = (intersections[index] + intersections[index + 1]) / 2;
      const candidate = { x: midX, y };
      if (pointInPolygon(candidate, points)) {
        return candidate;
      }
    }
  }
  return null;
}

interface RectangleLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

function uniqueSorted(values: number[]): number[] {
  values.sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of values) {
    if (result.length === 0 || Math.abs(value - result[result.length - 1]) > GEOMETRY_EPSILON) {
      result.push(value);
    }
  }
  return result;
}

function normalizeAngle(angle: number): number {
  let value = angle;
  while (value <= -Math.PI) value += Math.PI * 2;
  while (value > Math.PI) value -= Math.PI * 2;
  return value;
}

/**
 * 矩形并集：坐标压缩后沿空格子边界追踪闭合轮廓，内部拼块不会保留。
 * 只接受一个连通、无内部空洞的结果；否则抛错让调用方提示用户调整房间位置。
 */
export function unionRectanglesToPolygon(rectangles: readonly RectangleLike[]): LayoutPoint[] {
  const rects = rectangles.filter((rect) => (
    Number.isFinite(rect.x)
    && Number.isFinite(rect.y)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width > 0
    && rect.height > 0
  ));
  if (rects.length === 0) {
    throw new Error("至少需要一个有效矩形才能合并");
  }

  const xs = uniqueSorted(rects.flatMap((rect) => [rect.x, rect.x + rect.width]));
  const ys = uniqueSorted(rects.flatMap((rect) => [rect.y, rect.y + rect.height]));
  if (xs.length < 2 || ys.length < 2) {
    throw new Error("矩形尺寸无效");
  }

  const columns = xs.length - 1;
  const rows = ys.length - 1;
  const occupied: boolean[][] = Array.from({ length: rows }, () => Array<boolean>(columns).fill(false));
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const centerX = (xs[column] + xs[column + 1]) / 2;
      const centerY = (ys[row] + ys[row + 1]) / 2;
      occupied[row][column] = rects.some((rect) => (
        centerX >= rect.x - GEOMETRY_EPSILON
        && centerX <= rect.x + rect.width + GEOMETRY_EPSILON
        && centerY >= rect.y - GEOMETRY_EPSILON
        && centerY <= rect.y + rect.height + GEOMETRY_EPSILON
      ));
    }
  }

  interface DirectedEdge {
    a: LayoutPoint;
    b: LayoutPoint;
    used: boolean;
  }
  const edges: DirectedEdge[] = [];
  const addEdge = (a: LayoutPoint, b: LayoutPoint): void => {
    edges.push({ a, b, used: false });
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (!occupied[row][column]) {
        continue;
      }
      const left = xs[column];
      const right = xs[column + 1];
      const top = ys[row];
      const bottom = ys[row + 1];
      if (row === 0 || !occupied[row - 1][column]) {
        addEdge({ x: left, y: top }, { x: right, y: top });
      }
      if (column === columns - 1 || !occupied[row][column + 1]) {
        addEdge({ x: right, y: top }, { x: right, y: bottom });
      }
      if (row === rows - 1 || !occupied[row + 1][column]) {
        addEdge({ x: right, y: bottom }, { x: left, y: bottom });
      }
      if (column === 0 || !occupied[row][column - 1]) {
        addEdge({ x: left, y: bottom }, { x: left, y: top });
      }
    }
  }

  const outgoing = new Map<string, number[]>();
  for (let index = 0; index < edges.length; index += 1) {
    const key = pointKey(edges[index].a);
    const list = outgoing.get(key);
    if (list) {
      list.push(index);
    } else {
      outgoing.set(key, [index]);
    }
  }

  const chooseNext = (previous: DirectedEdge, candidates: number[]): number | null => {
    const incoming = Math.atan2(previous.b.y - previous.a.y, previous.b.x - previous.a.x);
    let bestIndex: number | null = null;
    let bestTurn = Number.POSITIVE_INFINITY;
    for (const index of candidates) {
      if (edges[index].used) {
        continue;
      }
      const candidate = edges[index];
      const outgoingAngle = Math.atan2(candidate.b.y - candidate.a.y, candidate.b.x - candidate.a.x);
      const turn = normalizeAngle(outgoingAngle - incoming);
      if (turn < bestTurn) {
        bestTurn = turn;
        bestIndex = index;
      }
    }
    return bestIndex;
  };

  const loops: LayoutPoint[][] = [];
  for (let start = 0; start < edges.length; start += 1) {
    if (edges[start].used) {
      continue;
    }
    const loop: LayoutPoint[] = [];
    let index = start;
    const startKey = pointKey(edges[start].a);
    let closed = false;
    let guard = edges.length + 1;
    while (guard > 0) {
      guard -= 1;
      const edge = edges[index];
      edge.used = true;
      loop.push(copyPoint(edge.a));
      if (pointKey(edge.b) === startKey) {
        closed = true;
        break;
      }
      const candidates = outgoing.get(pointKey(edge.b)) ?? [];
      const nextIndex = chooseNext(edge, candidates);
      if (nextIndex === null) {
        break;
      }
      index = nextIndex;
    }
    if (!closed) {
      throw new Error("矩形并集边界不闭合，请检查房间是否连成一片");
    }
    loops.push(loop);
  }

  const outer: LayoutPoint[][] = [];
  for (const loop of loops) {
    const area = polygonSignedArea(loop);
    if (Math.abs(area) <= GEOMETRY_EPSILON) {
      continue;
    }
    if (area < 0) {
      throw new Error("合并结果包含内部空洞，请调整房间位置后重试");
    }
    outer.push(loop);
  }
  if (outer.length === 0) {
    throw new Error("合并结果没有有效轮廓");
  }
  if (outer.length > 1) {
    throw new Error("选中的房间没有连成一片，无法合并为单个多边形");
  }
  return normalizePolygon(outer[0]);
}

function projectParam(point: LayoutPoint, start: LayoutPoint, end: LayoutPoint): number | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= GEOMETRY_EPSILON) {
    return null;
  }
  return ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
}

function lerpPoint(start: LayoutPoint, end: LayoutPoint, t: number): LayoutPoint {
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t
  };
}

/** 任意简单多边形并集；用于自由形状房间继续参与合并。 */
export function unionPolygonsToPolygon(polygons: readonly (readonly LayoutPoint[])[]): LayoutPoint[] {
  const valid = polygons.map((polygon) => {
    const normalized = normalizePolygon(polygon);
    if (!isSimplePolygon(normalized)) {
      throw new Error("待合并的房间轮廓不是简单多边形");
    }
    return normalized;
  });
  if (valid.length === 0) {
    throw new Error("至少需要一个多边形才能合并");
  }

  interface SplittableSegment {
    a: LayoutPoint;
    b: LayoutPoint;
    splits: number[];
  }
  const segments: SplittableSegment[] = [];
  for (const polygon of valid) {
    for (let index = 0; index < polygon.length; index += 1) {
      segments.push({
        a: polygon[index],
        b: polygon[(index + 1) % polygon.length],
        splits: []
      });
    }
  }

  for (let first = 0; first < segments.length; first += 1) {
    for (let second = first + 1; second < segments.length; second += 1) {
      const one = segments[first];
      const two = segments[second];
      const rx = one.b.x - one.a.x;
      const ry = one.b.y - one.a.y;
      const sx = two.b.x - two.a.x;
      const sy = two.b.y - two.a.y;
      const denominator = rx * sy - ry * sx;
      const qpx = two.a.x - one.a.x;
      const qpy = two.a.y - one.a.y;
      if (Math.abs(denominator) > GEOMETRY_EPSILON) {
        const t = (qpx * sy - qpy * sx) / denominator;
        const u = (qpx * ry - qpy * rx) / denominator;
        if (t >= -GEOMETRY_EPSILON && t <= 1 + GEOMETRY_EPSILON && u >= -GEOMETRY_EPSILON && u <= 1 + GEOMETRY_EPSILON) {
          one.splits.push(Math.min(1, Math.max(0, t)));
          two.splits.push(Math.min(1, Math.max(0, u)));
        }
      } else if (Math.abs(qpx * ry - qpy * rx) <= GEOMETRY_EPSILON) {
        for (const point of [two.a, two.b]) {
          const t = projectParam(point, one.a, one.b);
          if (t !== null && t >= -GEOMETRY_EPSILON && t <= 1 + GEOMETRY_EPSILON) {
            one.splits.push(Math.min(1, Math.max(0, t)));
          }
        }
        for (const point of [one.a, one.b]) {
          const u = projectParam(point, two.a, two.b);
          if (u !== null && u >= -GEOMETRY_EPSILON && u <= 1 + GEOMETRY_EPSILON) {
            two.splits.push(Math.min(1, Math.max(0, u)));
          }
        }
      }
    }
  }

  const unique = new Map<string, { a: LayoutPoint; b: LayoutPoint }>();
  for (const segment of segments) {
    const values = [0, 1, ...segment.splits].sort((a, b) => a - b);
    for (let index = 0; index + 1 < values.length; index += 1) {
      if (values[index + 1] - values[index] <= GEOMETRY_EPSILON) {
        continue;
      }
      const a = lerpPoint(segment.a, segment.b, values[index]);
      const b = lerpPoint(segment.a, segment.b, values[index + 1]);
      if (samePoint(a, b)) {
        continue;
      }
      const aKey = pointKey(a);
      const bKey = pointKey(b);
      const key = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
      if (!unique.has(key)) {
        unique.set(key, { a, b });
      }
    }
  }

  const isInsideUnion = (point: LayoutPoint): boolean => valid.some((polygon) => pointInPolygon(point, polygon));
  interface DirectedEdge {
    a: LayoutPoint;
    b: LayoutPoint;
    used: boolean;
  }
  const edges: DirectedEdge[] = [];
  for (const segment of unique.values()) {
    const midX = (segment.a.x + segment.b.x) / 2;
    const midY = (segment.a.y + segment.b.y) / 2;
    const dx = segment.b.x - segment.a.x;
    const dy = segment.b.y - segment.a.y;
    const length = Math.hypot(dx, dy);
    if (length <= GEOMETRY_EPSILON) {
      continue;
    }
    const offset = 1e-4;
    const normalX = -dy / length;
    const normalY = dx / length;
    const left = { x: midX + normalX * offset, y: midY + normalY * offset };
    const right = { x: midX - normalX * offset, y: midY - normalY * offset };
    const insideLeft = isInsideUnion(left);
    const insideRight = isInsideUnion(right);
    if (insideLeft === insideRight) {
      continue;
    }
    // 与矩形并集保持同一朝向：内部在左侧，外侧轮廓的鞋带面积为正，内部空洞为负。
    if (insideLeft) {
      edges.push({ a: segment.a, b: segment.b, used: false });
    } else {
      edges.push({ a: segment.b, b: segment.a, used: false });
    }
  }

  const outgoing = new Map<string, number[]>();
  for (let index = 0; index < edges.length; index += 1) {
    const key = pointKey(edges[index].a);
    const list = outgoing.get(key);
    if (list) {
      list.push(index);
    } else {
      outgoing.set(key, [index]);
    }
  }

  const chooseNext = (previous: DirectedEdge, candidates: number[]): number | null => {
    const incoming = Math.atan2(previous.b.y - previous.a.y, previous.b.x - previous.a.x);
    let bestIndex: number | null = null;
    let bestTurn = Number.POSITIVE_INFINITY;
    for (const index of candidates) {
      if (edges[index].used) {
        continue;
      }
      const candidate = edges[index];
      const outgoingAngle = Math.atan2(candidate.b.y - candidate.a.y, candidate.b.x - candidate.a.x);
      const turn = normalizeAngle(outgoingAngle - incoming);
      if (turn < bestTurn) {
        bestTurn = turn;
        bestIndex = index;
      }
    }
    return bestIndex;
  };

  const loops: LayoutPoint[][] = [];
  for (let start = 0; start < edges.length; start += 1) {
    if (edges[start].used) {
      continue;
    }
    const loop: LayoutPoint[] = [];
    let index = start;
    const startKey = pointKey(edges[start].a);
    let closed = false;
    let guard = edges.length + 1;
    while (guard > 0) {
      guard -= 1;
      const edge = edges[index];
      edge.used = true;
      loop.push(copyPoint(edge.a));
      if (pointKey(edge.b) === startKey) {
        closed = true;
        break;
      }
      const nextIndex = chooseNext(edge, outgoing.get(pointKey(edge.b)) ?? []);
      if (nextIndex === null) {
        break;
      }
      index = nextIndex;
    }
    if (!closed) {
      throw new Error("多边形并集边界不闭合，请检查房间轮廓");
    }
    loops.push(loop);
  }

  const outer: LayoutPoint[][] = [];
  for (const loop of loops) {
    const area = polygonSignedArea(loop);
    if (Math.abs(area) <= GEOMETRY_EPSILON) {
      continue;
    }
    if (area < 0) {
      throw new Error("合并结果包含内部空洞，请调整房间位置后重试");
    }
    outer.push(loop);
  }
  if (outer.length === 0) {
    throw new Error("合并结果没有有效轮廓");
  }
  if (outer.length > 1) {
    throw new Error("选中的房间没有连成一片，无法合并为单个多边形");
  }
  return normalizePolygon(outer[0]);
}

/** 合并多个房间为一个多边形；全部为矩形时走精确矩形并集，否则走任意简单多边形并集。 */
export function unionRoomsToPolygon(rooms: readonly LayoutRoom[]): LayoutPoint[] {
  if (!Array.isArray(rooms) || rooms.length < 2) {
    throw new Error("至少选择两个房间才能合并");
  }
  const allRectangles = rooms.every((room) => !Array.isArray(room.points) || room.points.length === 0);
  if (allRectangles) {
    return unionRectanglesToPolygon(rooms);
  }
  return unionPolygonsToPolygon(rooms.map((room) => roomOutline(room)));
}

/** 派生墙段：由房间轮廓去重切分得到，不单独持久化。 */
export interface LayoutWall {
  id: string;
  a: LayoutPoint;
  b: LayoutPoint;
  /** 覆盖该墙段的房间；多于一个即为共享墙。 */
  roomIds: string[];
  kind: "exterior" | "shared";
  /** 单位法向量，指向第一个房间的外侧。 */
  normal: LayoutPoint;
  length: number;
  /** 该墙段自身的墙厚（米）；缺省跟随布局 wallThicknessM。 */
  thicknessM?: number | null;
}

export interface LayoutRoomOverlap {
  roomIds: [string, string];
  names: [string, string];
}

export interface LayoutWallGraph {
  walls: LayoutWall[];
  overlaps: LayoutRoomOverlap[];
  warnings: string[];
}

const WALL_SNAP = 1;
const WALL_INSIDE_MARGIN = 0.75;

function snapWallPoint(point: LayoutPoint): LayoutPoint {
  return { x: Math.round(point.x / WALL_SNAP) * WALL_SNAP, y: Math.round(point.y / WALL_SNAP) * WALL_SNAP };
}

function distanceToSegment(point: LayoutPoint, start: LayoutPoint, end: LayoutPoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= GEOMETRY_EPSILON) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }
  const t = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

/** 点是否严格位于房间内部（离轮廓至少 margin 像素），用于识别重叠区域。 */
function strictlyInsideRoom(point: LayoutPoint, room: LayoutRoom, outline: readonly LayoutPoint[]): boolean {
  if (!pointInRoom(point, room)) {
    return false;
  }
  for (let index = 0; index < outline.length; index += 1) {
    if (distanceToSegment(point, outline[index], outline[(index + 1) % outline.length]) <= WALL_INSIDE_MARGIN) {
      return false;
    }
  }
  return true;
}

/**
 * 从房间轮廓派生墙段图。
 *
 * 1. 收集每个房间的边，按两两求交/投影切分成原子线段；
 * 2. 端点按 1 像素量化后去重，覆盖房间数 > 1 的是共享墙，否则是外墙；
 * 3. 落在其他房间内部的线段（房间重叠）不生成墙，改为警告；
 * 4. 返回墙段、重叠对与可展示的警告文案。
 *
 * 墙体是派生结果，`LayoutRoom` 始终是唯一几何数据源。
 */
export function buildLayoutWalls(rooms: readonly LayoutRoom[]): LayoutWallGraph {
  const outlines = rooms
    .map((room) => ({ room, points: roomOutline(room) }))
    .filter((entry) => entry.points.length >= 3);

  interface Segment {
    roomId: string;
    a: LayoutPoint;
    b: LayoutPoint;
    splits: number[];
  }
  const segments: Segment[] = [];
  for (const entry of outlines) {
    for (let index = 0; index < entry.points.length; index += 1) {
      const a = entry.points[index];
      const b = entry.points[(index + 1) % entry.points.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) <= GEOMETRY_EPSILON) {
        continue;
      }
      segments.push({ roomId: entry.room.id, a, b, splits: [] });
    }
  }

  for (let first = 0; first < segments.length; first += 1) {
    for (let second = first + 1; second < segments.length; second += 1) {
      const one = segments[first];
      const two = segments[second];
      if (one.roomId === two.roomId) {
        continue;
      }
      const rx = one.b.x - one.a.x;
      const ry = one.b.y - one.a.y;
      const sx = two.b.x - two.a.x;
      const sy = two.b.y - two.a.y;
      const denominator = rx * sy - ry * sx;
      const qpx = two.a.x - one.a.x;
      const qpy = two.a.y - one.a.y;
      if (Math.abs(denominator) > GEOMETRY_EPSILON) {
        const t = (qpx * sy - qpy * sx) / denominator;
        const u = (qpx * ry - qpy * rx) / denominator;
        if (t >= -GEOMETRY_EPSILON && t <= 1 + GEOMETRY_EPSILON && u >= -GEOMETRY_EPSILON && u <= 1 + GEOMETRY_EPSILON) {
          one.splits.push(Math.min(1, Math.max(0, t)));
          two.splits.push(Math.min(1, Math.max(0, u)));
        }
      } else if (Math.abs(qpx * ry - qpy * rx) <= GEOMETRY_EPSILON) {
        // 共线：把彼此端点投影到对方线段上，补齐 T 型接点。
        for (const point of [two.a, two.b]) {
          const t = projectParam(point, one.a, one.b);
          if (t !== null && t >= -GEOMETRY_EPSILON && t <= 1 + GEOMETRY_EPSILON) {
            one.splits.push(Math.min(1, Math.max(0, t)));
          }
        }
        for (const point of [one.a, one.b]) {
          const u = projectParam(point, two.a, two.b);
          if (u !== null && u >= -GEOMETRY_EPSILON && u <= 1 + GEOMETRY_EPSILON) {
            two.splits.push(Math.min(1, Math.max(0, u)));
          }
        }
      }
    }
  }

  interface Atomic {
    a: LayoutPoint;
    b: LayoutPoint;
    roomIds: Set<string>;
  }
  const atomic = new Map<string, Atomic>();
  for (const segment of segments) {
    const values = [0, 1, ...segment.splits].sort((left, right) => left - right);
    for (let index = 0; index + 1 < values.length; index += 1) {
      if (values[index + 1] - values[index] <= GEOMETRY_EPSILON) {
        continue;
      }
      const a = snapWallPoint(lerpPoint(segment.a, segment.b, values[index]));
      const b = snapWallPoint(lerpPoint(segment.a, segment.b, values[index + 1]));
      if (a.x === b.x && a.y === b.y) {
        continue;
      }
      const aKey = `${a.x},${a.y}`;
      const bKey = `${b.x},${b.y}`;
      const key = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
      let entry = atomic.get(key);
      if (!entry) {
        entry = { a, b, roomIds: new Set<string>() };
        atomic.set(key, entry);
      }
      entry.roomIds.add(segment.roomId);
    }
  }

  const overlaps = findRoomOverlaps(rooms);

  const walls: LayoutWall[] = [];
  for (const entry of atomic.values()) {
    const mid = { x: (entry.a.x + entry.b.x) / 2, y: (entry.a.y + entry.b.y) / 2 };
    // 落在其他房间内部的边（房间重叠造成）不生成墙，避免重叠区域出现穿模墙体。
    const hidden = outlines.some((candidate) => (
      !entry.roomIds.has(candidate.room.id)
      && strictlyInsideRoom(mid, candidate.room, candidate.points)
    ));
    if (hidden) {
      continue;
    }
    const roomIds = [...entry.roomIds];
    const host = outlines.find((candidate) => candidate.room.id === roomIds[0]);
    const dx = entry.b.x - entry.a.x;
    const dy = entry.b.y - entry.a.y;
    const length = Math.hypot(dx, dy);
    let nx = dy / length;
    let ny = -dx / length;
    if (host && pointInRoom({ x: mid.x + nx * 2, y: mid.y + ny * 2 }, host.room)) {
      nx = -nx;
      ny = -ny;
    }
    const aKey = `${entry.a.x},${entry.a.y}`;
    const bKey = `${entry.b.x},${entry.b.y}`;
    const id = aKey < bKey ? `wall-${aKey}-${bKey}` : `wall-${bKey}-${aKey}`;
    walls.push({
      id,
      a: entry.a,
      b: entry.b,
      roomIds,
      kind: roomIds.length > 1 ? "shared" : "exterior",
      normal: { x: nx, y: ny },
      length
    });
  }
  walls.sort((left, right) => (
    (left.a.x + left.a.y) - (right.a.x + right.a.y) || left.id.localeCompare(right.id)
  ));

  const warnings = overlaps.map((overlap) => (
    `房间「${overlap.names[0]}」与「${overlap.names[1]}」重叠：重叠区域不生成墙体，请调整房间边界`
  ));

  return { walls, overlaps, warnings };
}

/** 找出离目标点最近的墙段；用于 2D 挂墙添加与门窗重新附着。 */
export function nearestLayoutWall(
  walls: readonly LayoutWall[],
  point: LayoutPoint,
  tolerance = 20
): { wall: LayoutWall; t: number; distance: number } | null {
  let best: { wall: LayoutWall; t: number; distance: number } | null = null;
  for (const wall of walls) {
    const projected = projectParam(point, wall.a, wall.b);
    const t = Math.min(1, Math.max(0, projected === null ? 0 : projected));
    const anchor = pointOnWall(wall, t);
    const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
    if (distance > tolerance) {
      continue;
    }
    if (!best || distance < best.distance) {
      best = { wall, t, distance };
    }
  }
  return best;
}

/** 墙上归一化位置对应的画布坐标。 */
export function pointOnWall(wall: Pick<LayoutWall, "a" | "b">, t: number): LayoutPoint {
  const value = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  return {
    x: wall.a.x + (wall.b.x - wall.a.x) * value,
    y: wall.a.y + (wall.b.y - wall.a.y) * value
  };
}

export interface ResolvedLayoutOpening {
  opening: LayoutOpening;
  wall: LayoutWall;
  /** 洞口中心距墙起点的像素距离。 */
  distance: number;
  width: number;
  height: number;
  sill: number;
}

export interface ResolvedOpeningSet {
  resolved: ResolvedLayoutOpening[];
  unattached: LayoutOpening[];
}

/** 门窗像素尺寸：有标定按米换算，否则使用名义比例回退。 */
export function openingPixelMetrics(
  opening: Pick<LayoutOpening, "widthM" | "heightM" | "sillM">,
  metersPerPixel: number | null | undefined
): { width: number; height: number; sill: number } {
  const mpp = typeof metersPerPixel === "number" && Number.isFinite(metersPerPixel) && metersPerPixel > 0
    ? metersPerPixel
    : FALLBACK_METERS_PER_PIXEL;
  return {
    width: Math.max(6, opening.widthM / mpp),
    height: Math.max(6, opening.heightM / mpp),
    sill: Math.max(0, opening.sillM / mpp)
  };
}

/**
 * 把持久化的门窗挂到派生墙图上：优先按 wallId 命中，找不到或已失效时按 anchor
 * 就近重新附着；仍找不到的进入 unattached，由界面明确提示。
 */
export function resolveOpenings(
  openings: readonly LayoutOpening[] | null | undefined,
  walls: readonly LayoutWall[],
  metersPerPixel?: number | null,
  tolerance = 24
): ResolvedOpeningSet {
  const resolved: ResolvedLayoutOpening[] = [];
  const unattached: LayoutOpening[] = [];
  for (const opening of Array.isArray(openings) ? openings : []) {
    let wall = walls.find((candidate) => candidate.id === opening.wallId) ?? null;
    if (!wall) {
      const nearest = nearestLayoutWall(walls, opening.anchor, tolerance);
      wall = nearest?.wall ?? null;
    }
    if (!wall) {
      unattached.push(opening);
      continue;
    }
    const projected = projectParam(opening.anchor, wall.a, wall.b);
    const t = Math.min(1, Math.max(0, projected === null ? opening.t : projected));
    const distance = t * wall.length;
    const metrics = openingPixelMetrics(opening, metersPerPixel);
    const width = Math.min(metrics.width, Math.max(6, wall.length * 0.92));
    resolved.push({
      opening,
      wall,
      distance,
      width,
      height: metrics.height,
      sill: metrics.sill
    });
  }
  return { resolved, unattached };
}

/** 墙角节点：多段墙共享同一个节点，移动节点即共享变形，不会产生缝隙。 */
export interface LayoutWallNode {
  id: string;
  x: number;
  y: number;
}

/** 持久化墙段：a/b 为节点 ID，roomIds 记录墙两侧的房间。 */
export interface LayoutWallEdge {
  id: string;
  a: string;
  b: string;
  /** 单段墙厚（米）；null 表示跟随布局 wallThicknessM。 */
  thicknessM?: number | null;
  /** 引用该墙的房间；长度 1 为外墙，多于 1 为共享墙。 */
  roomIds: string[];
}

/** 持久化墙图：节点 + 墙段，是户型墙体的唯一几何来源。 */
export interface LayoutWallGraphState {
  nodes: LayoutWallNode[];
  walls: LayoutWallEdge[];
}

/** 墙图迁移结果：墙图 + 已挂到墙上的房间 + 需要提示的问题。 */
export interface LayoutWallMigration {
  graph: LayoutWallGraphState;
  rooms: LayoutRoom[];
  warnings: string[];
}

export interface LayoutWallSource {
  rooms: readonly LayoutRoom[];
  wallNodes?: LayoutWallNode[] | null;
  walls?: LayoutWallEdge[] | null;
}

function wallEdgeAnchorId(point: LayoutPoint): string {
  return `node-${point.x}-${point.y}`;
}

function wallEdgeId(a: LayoutPoint, b: LayoutPoint): string {
  const aKey = `${a.x},${a.y}`;
  const bKey = `${b.x},${b.y}`;
  return aKey < bKey ? `wall-${aKey}-${bKey}` : `wall-${bKey}-${aKey}`;
}

/**
 * 由持久化墙图水合成可渲染墙段：节点坐标 → 线段、法向与长度，房间数量决定内外墙。
 * 法向朝向墙体第一个房间的外侧，与旧派生结果保持一致，门窗开向才不会翻转。
 */
export function hydrateLayoutWalls(
  graph: Pick<LayoutWallGraphState, "nodes" | "walls"> | null | undefined,
  rooms: readonly LayoutRoom[] = []
): LayoutWall[] {
  if (!graph || !Array.isArray(graph.walls) || !Array.isArray(graph.nodes)) {
    return [];
  }
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const roomById = new Map(rooms.map((room) => [room.id, room]));
  const walls: LayoutWall[] = [];
  for (const edge of graph.walls) {
    const start = nodeById.get(edge.a);
    const end = nodeById.get(edge.b);
    if (!start || !end) {
      continue;
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length <= GEOMETRY_EPSILON) {
      continue;
    }
    let nx = dy / length;
    let ny = -dx / length;
    const hostId = Array.isArray(edge.roomIds) ? edge.roomIds[0] : undefined;
    const host = hostId ? roomById.get(hostId) : undefined;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    if (host && pointInRoom({ x: mid.x + nx * 2, y: mid.y + ny * 2 }, host)) {
      nx = -nx;
      ny = -ny;
    }
    walls.push({
      id: edge.id,
      a: { x: start.x, y: start.y },
      b: { x: end.x, y: end.y },
      roomIds: [...edge.roomIds],
      kind: edge.roomIds.length > 1 ? "shared" : "exterior",
      normal: { x: nx, y: ny },
      length,
      thicknessM: Number.isFinite(edge.thicknessM) && (edge.thicknessM as number) > 0
        ? (edge.thicknessM as number)
        : null
    });
  }
  walls.sort((left, right) => (
    (left.a.x + left.a.y) - (right.a.x + right.a.y) || left.id.localeCompare(right.id)
  ));
  return walls;
}

/**
 * 布局的最终墙图：优先用持久化墙图；没挂墙的房间（新增房间、旧数据）按轮廓派生补齐，
 * 保证 2D 与 3D 看到的是同一份墙。
 */
export function layoutWallsFor(layout: LayoutWallSource): LayoutWall[] {
  const persisted = Array.isArray(layout.walls) && layout.walls.length > 0
    ? hydrateLayoutWalls({ nodes: Array.isArray(layout.wallNodes) ? layout.wallNodes : [], walls: layout.walls }, layout.rooms)
    : [];
  const covered = new Set<string>();
  for (const wall of persisted) {
    for (const roomId of wall.roomIds) {
      covered.add(roomId);
    }
  }
  const orphanRooms = layout.rooms.filter((room) => !covered.has(room.id));
  if (orphanRooms.length === 0) {
    return persisted;
  }
  const known = new Set(persisted.map((wall) => wall.id));
  const extra = buildLayoutWalls(orphanRooms).walls.filter((wall) => !known.has(wall.id));
  return [...persisted, ...extra];
}

/** 房间边界节点 ID（按闭环顺序）；未挂墙或闭环断裂时返回空数组。 */
export function roomWallNodeIds(room: Pick<LayoutRoom, "wallIds">, graph: LayoutWallGraphState): string[] {
  const wallIds = Array.isArray(room.wallIds) ? room.wallIds : [];
  const wallById = new Map(graph.walls.map((wall) => [wall.id, wall]));
  return walkRoomLoopNodes(wallIds, wallById) ?? [];
}

function walkRoomLoopNodes(
  wallIds: readonly string[],
  wallById: ReadonlyMap<string, LayoutWallEdge>
): string[] | null {
  if (wallIds.length < 3) {
    return null;
  }
  let cursor: string | null = null;
  const nodes: string[] = [];
  for (const wallId of wallIds) {
    const wall = wallById.get(wallId);
    if (!wall) {
      return null;
    }
    let entry: string;
    let exit: string;
    if (cursor === null) {
      entry = wall.a;
      exit = wall.b;
    } else if (wall.a === cursor) {
      entry = wall.a;
      exit = wall.b;
    } else if (wall.b === cursor) {
      entry = wall.b;
      exit = wall.a;
    } else {
      return null;
    }
    nodes.push(entry);
    cursor = exit;
  }
  // 闭环：最后一段的出口必须回到第一段的入口。
  const first = wallById.get(wallIds[0]);
  if (!first || cursor !== first.a) {
    return null;
  }
  return nodes;
}

function walkRoomLoop(
  wallIds: readonly string[],
  wallById: ReadonlyMap<string, LayoutWallEdge>,
  nodeById: ReadonlyMap<string, LayoutWallNode>
): LayoutPoint[] | null {
  const nodeIds = walkRoomLoopNodes(wallIds, wallById);
  if (!nodeIds) {
    return null;
  }
  const points: LayoutPoint[] = [];
  for (const nodeId of nodeIds) {
    const node = nodeById.get(nodeId);
    if (!node) {
      return null;
    }
    points.push({ x: node.x, y: node.y });
  }
  return points;
}

/** 按墙图重算房间轮廓；未挂墙或闭环断裂的房间原样返回，避免误删几何。 */
export function syncRoomsWithWalls(
  rooms: readonly LayoutRoom[],
  graph: LayoutWallGraphState
): LayoutRoom[] {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const wallById = new Map(graph.walls.map((wall) => [wall.id, wall]));
  return rooms.map((room) => {
    if (!Array.isArray(room.wallIds) || room.wallIds.length === 0) {
      return room;
    }
    const points = walkRoomLoop(room.wallIds, wallById, nodeById);
    if (!points || points.length < 3) {
      return room;
    }
    return {
      ...room,
      ...roomBounds({ x: 0, y: 0, width: 0, height: 0, points }),
      points
    };
  });
}

/** 把房间边界墙串成有序闭环；断裂、悬空或存在多余边时返回 null。 */
function chainRoomWalls(roomId: string, walls: readonly LayoutWallEdge[]): string[] | null {
  const boundary = walls.filter((wall) => wall.roomIds.includes(roomId));
  if (boundary.length < 3) {
    return null;
  }
  const remaining = new Map(boundary.map((wall) => [wall.id, wall]));
  const first = boundary[0];
  remaining.delete(first.id);
  const ordered = [first.id];
  const startNode = first.a;
  let cursor = first.b;
  while (cursor !== startNode && remaining.size > 0) {
    let picked: LayoutWallEdge | null = null;
    for (const wall of remaining.values()) {
      if (wall.a === cursor || wall.b === cursor) {
        picked = wall;
        break;
      }
    }
    if (!picked) {
      return null;
    }
    cursor = picked.a === cursor ? picked.b : picked.a;
    remaining.delete(picked.id);
    ordered.push(picked.id);
  }
  if (cursor !== startNode || remaining.size > 0) {
    return null;
  }
  return ordered;
}

/**
 * 迁移：把「房间轮廓即墙体」的旧布局转换成共享墙图。
 *
 * 复用 buildLayoutWalls 的端点量化、共线合并与 T 型切分结果，节点按量化坐标发 ID，
 * 房间边界原子段按端点邻接串成有序闭环。转换后墙体只有一份几何，相邻房间共享同一段墙。
 */
export function migrateLayoutToWallGraph(rooms: readonly LayoutRoom[]): LayoutWallMigration {
  const derived = buildLayoutWalls(rooms);
  const nodes = new Map<string, LayoutWallNode>();
  const walls: LayoutWallEdge[] = [];
  for (const wall of derived.walls) {
    const a = wallEdgeAnchorId(wall.a);
    const b = wallEdgeAnchorId(wall.b);
    if (a === b) {
      continue;
    }
    if (!nodes.has(a)) {
      nodes.set(a, { id: a, x: wall.a.x, y: wall.a.y });
    }
    if (!nodes.has(b)) {
      nodes.set(b, { id: b, x: wall.b.x, y: wall.b.y });
    }
    walls.push({
      id: wallEdgeId(wall.a, wall.b),
      a,
      b,
      thicknessM: null,
      roomIds: [...wall.roomIds]
    });
  }
  const graph: LayoutWallGraphState = { nodes: [...nodes.values()], walls };
  const wallById = new Map(walls.map((wall) => [wall.id, wall]));
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const warnings = [...derived.warnings];
  const nextRooms = rooms.map((room) => {
    const wallIds = chainRoomWalls(room.id, walls);
    const points = wallIds ? walkRoomLoop(wallIds, wallById, nodeById) : null;
    if (!wallIds || !points || points.length < 3) {
      warnings.push(`房间「${room.name}」边界墙未能闭合成环，已保留原轮廓`);
      return room;
    }
    return {
      ...room,
      ...roomBounds({ x: 0, y: 0, width: 0, height: 0, points }),
      points,
      wallIds
    };
  });
  return { graph, rooms: nextRooms, warnings };
}

/** 平移一组墙节点；共享节点只移动一次，房间轮廓随后统一水合，不会裂开。 */
export function translateWallNodes(
  graph: LayoutWallGraphState,
  nodeIds: readonly string[],
  dx: number,
  dy: number,
  bounds?: { width: number; height: number } | null
): LayoutWallGraphState {
  const moving = new Set(nodeIds);
  if (moving.size === 0) {
    return graph;
  }
  let moveX = Number.isFinite(dx) ? dx : 0;
  let moveY = Number.isFinite(dy) ? dy : 0;
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    const targets = graph.nodes.filter((node) => moving.has(node.id));
    if (targets.length > 0) {
      const minX = Math.min(...targets.map((node) => node.x));
      const maxX = Math.max(...targets.map((node) => node.x));
      const minY = Math.min(...targets.map((node) => node.y));
      const maxY = Math.max(...targets.map((node) => node.y));
      moveX = Math.min(Math.max(moveX, -minX), bounds.width - maxX);
      moveY = Math.min(Math.max(moveY, -minY), bounds.height - maxY);
    }
  }
  return {
    nodes: graph.nodes.map((node) => moving.has(node.id)
      ? { ...node, x: Math.round(node.x + moveX), y: Math.round(node.y + moveY) }
      : node),
    walls: graph.walls
  };
}

/** 顶点合并结果：新墙图、墙段 ID 映射与合并统计。 */
export interface WallNodeMergeResult {
  graph: LayoutWallGraphState;
  /** 旧墙段 ID → 合并后保留的墙段 ID，用于同步房间的 wallIds。 */
  wallIdMap: Record<string, string>;
  /** 被合并掉的节点数量（选中 n 个节点时为 n - 1）。 */
  merged: number;
  /** 合并后的节点坐标；未发生合并时为 null。 */
  target: LayoutPoint | null;
  /** 两端被并到同一节点而退化的墙段 ID，调用方需据此拒绝会破环的合并。 */
  removed: string[];
}

/**
 * 把选中的墙节点合并成同一个节点：代表节点落到 target（缺省取选中节点的中心），
 * 端点重合的墙段去重成一段共享墙（roomIds 合并），并把墙段 ID 映射回调用方。
 *
 * 只处理显式选中的节点，不做「按容差自动吸附」——自动吸附会把用户没选中的
 * 墙角一起拖走，正是 0.5.4 那条路径被移除的原因。
 */
function applyNodeRemap(
  graph: LayoutWallGraphState,
  remap: ReadonlyMap<string, string>,
  positions?: ReadonlyMap<string, LayoutPoint>
): { graph: LayoutWallGraphState; wallIdMap: Record<string, string>; removed: string[] } {
  const walls: LayoutWallEdge[] = [];
  const byKey = new Map<string, LayoutWallEdge>();
  const wallIdMap: Record<string, string> = {};
  const removed: string[] = [];
  for (const wall of graph.walls) {
    const a = remap.get(wall.a) ?? wall.a;
    const b = remap.get(wall.b) ?? wall.b;
    if (a === b) {
      removed.push(wall.id);
      continue;
    }
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const existing = byKey.get(key);
    if (existing) {
      for (const roomId of wall.roomIds) {
        if (!existing.roomIds.includes(roomId)) {
          existing.roomIds.push(roomId);
        }
      }
      wallIdMap[wall.id] = existing.id;
      continue;
    }
    const next: LayoutWallEdge = { ...wall, a, b, roomIds: [...wall.roomIds] };
    byKey.set(key, next);
    walls.push(next);
    wallIdMap[wall.id] = wall.id;
  }
  const nodes = graph.nodes
    .filter((node) => (remap.get(node.id) ?? node.id) === node.id)
    .map((node) => {
      const position = positions?.get(node.id);
      return position ? { ...node, x: position.x, y: position.y } : { ...node };
    });
  return { graph: { nodes, walls }, wallIdMap, removed };
}

export function mergeSelectedWallNodes(
  graph: LayoutWallGraphState,
  nodeIds: readonly string[],
  target?: LayoutPoint | null
): WallNodeMergeResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const selected = [...new Set(nodeIds)].filter((id) => nodeById.has(id));
  if (selected.length < 2) {
    return { graph, wallIdMap: {}, merged: 0, target: null, removed: [] };
  }
  // 代表节点按 ID 升序取第一个，保证同一组选择每次合并的结果一致。
  selected.sort((left, right) => left.localeCompare(right));
  const representative = selected[0];
  const members = selected.map((id) => nodeById.get(id) as LayoutWallNode);
  const average = {
    x: Math.round(members.reduce((sum, node) => sum + node.x, 0) / members.length),
    y: Math.round(members.reduce((sum, node) => sum + node.y, 0) / members.length)
  };
  const degree = new Map<string, number>();
  for (const wall of graph.walls) {
    degree.set(wall.a, (degree.get(wall.a) ?? 0) + 1);
    degree.set(wall.b, (degree.get(wall.b) ?? 0) + 1);
  }
  // 两点合并优先吸附到已有的墙端 / 交汇点，其次吸附到中点附近的现有节点，
  // 都没有才取两点连线中点，避免把房间压塌或凭空造出一个孤立节点。
  const junction = [...members].sort((left, right) => (degree.get(right.id) ?? 0) - (degree.get(left.id) ?? 0))[0];
  const nearby = graph.nodes.find((node) => (
    !selected.includes(node.id) && Math.hypot(node.x - average.x, node.y - average.y) <= 2
  ));
  const mergedTarget = target && Number.isFinite(target.x) && Number.isFinite(target.y)
    ? { x: Math.round(target.x), y: Math.round(target.y) }
    : members.length === 2 && (degree.get(junction.id) ?? 0) >= 3
      ? { x: junction.x, y: junction.y }
      : nearby
        ? { x: nearby.x, y: nearby.y }
        : average;
  const remap = new Map(selected.map((id) => [id, representative]));
  const applied = applyNodeRemap(graph, remap, new Map([[representative, mergedTarget]]));
  return {
    graph: applied.graph,
    wallIdMap: applied.wallIdMap,
    merged: selected.length - 1,
    target: mergedTarget,
    removed: applied.removed
  };
}

/**
 * 把相距不超过 tolerance 的墙节点吸附成同一个，重合墙段去重。
 *
 * 两间房错开一两像素时，合并完选中的两处顶点后仍有平行双墙；这里顺手把这类
 * 近邻节点并掉，让贴合区域真的只剩一段共享墙。
 */
export function mergeNearbyWallNodes(
  graph: LayoutWallGraphState,
  tolerance = 2
): { graph: LayoutWallGraphState; wallIdMap: Record<string, string>; removed: string[]; snapped: number } {
  const sorted = [...graph.nodes].sort((left, right) => left.id.localeCompare(right.id));
  const clusters: LayoutWallNode[] = [];
  const remap = new Map<string, string>();
  for (const node of sorted) {
    const host = clusters.find((candidate) => Math.hypot(candidate.x - node.x, candidate.y - node.y) <= tolerance);
    if (host) {
      remap.set(node.id, host.id);
    } else {
      clusters.push(node);
    }
  }
  if (remap.size === 0) {
    return { graph, wallIdMap: {}, removed: [], snapped: 0 };
  }
  const applied = applyNodeRemap(graph, remap);
  return { ...applied, snapped: remap.size };
}

export interface WallNodeMergePlan {
  ok: boolean;
  reason: string | null;
  graph: LayoutWallGraphState;
  rooms: LayoutRoom[];
  target: LayoutPoint | null;
  merged: number;
  /** 自动吸附掉的近邻节点数。 */
  snapped: number;
  adjacent: RoomOverlapDetail[];
  overlaps: RoomOverlapDetail[];
}

/**
 * 合并墙节点的完整流程：合并选中节点 → 吸附近邻节点并重建墙图 → 重算房间轮廓 →
 * 再校验自交与重叠。
 *
 * 校验失败时 `rooms` 保持合并前的房间，调用方不要写入布局即可实现回滚，
 * 不会把用户留在半成品状态。
 */
export function planWallNodeMerge(
  layout: {
    wallNodes?: readonly LayoutWallNode[] | null;
    walls?: readonly LayoutWallEdge[] | null;
    rooms: readonly LayoutRoom[];
  },
  nodeIds: readonly string[],
  options: RoomOverlapOptions = {}
): WallNodeMergePlan {
  const graph: LayoutWallGraphState = {
    nodes: [...(layout.wallNodes ?? [])],
    walls: [...(layout.walls ?? [])]
  };
  const base: WallNodeMergePlan = {
    ok: false,
    reason: null,
    graph,
    rooms: [...layout.rooms],
    target: null,
    merged: 0,
    snapped: 0,
    adjacent: [],
    overlaps: []
  };
  const merged = mergeSelectedWallNodes(graph, nodeIds);
  if (merged.merged === 0) {
    return { ...base, reason: "请至少选中两个不同的墙节点" };
  }
  if (merged.removed.length > 0) {
    return {
      ...base,
      graph: merged.graph,
      target: merged.target,
      merged: merged.merged,
      reason: "这组顶点合并后会出现退化墙段（两端并到一点），请换一组顶点"
    };
  }
  const snap = mergeNearbyWallNodes(merged.graph, options.vertexTolerancePx ?? 2);
  const graphAfter = snap.graph;
  // 去重会把共享墙替换成另一段墙的 ID，房间边界引用顺序可能被打乱，
  // 先按新墙图重新串成闭环，再重算轮廓。
  const remappedRooms = remapRoomWallIds(
    remapRoomWallIds(layout.rooms, merged.wallIdMap),
    snap.wallIdMap
  ).map((room) => {
    if (!Array.isArray(room.wallIds) || room.wallIds.length === 0) {
      return room;
    }
    const ordered = chainRoomWalls(room.id, graphAfter.walls);
    return ordered && ordered.length >= 3 ? { ...room, wallIds: ordered } : room;
  });
  const rooms = syncRoomsWithWalls(remappedRooms, graphAfter);
  const next: WallNodeMergePlan = {
    ...base,
    graph: graphAfter,
    target: merged.target,
    merged: merged.merged,
    snapped: snap.snapped
  };
  const invalid = rooms.find((room) => {
    const outline = roomOutline(room);
    return outline.length >= 3 && !isSimplePolygon(outline);
  });
  if (invalid) {
    return { ...next, reason: `合并后房间「${invalid.name}」轮廓会自交，已回滚到合并前状态` };
  }
  const details = classifyRoomOverlaps(rooms, options);
  const overlaps = details.filter((detail) => detail.kind === "overlap");
  const adjacent = details.filter((detail) => detail.kind === "adjacent");
  if (overlaps.length > 0) {
    const worst = [...overlaps].sort((left, right) => right.ratio - left.ratio)[0];
    const squareMeters = options.metersPerPixel ? worst.area * options.metersPerPixel ** 2 : null;
    const areaText = squareMeters !== null ? `${squareMeters.toFixed(2)} m²` : `${Math.round(worst.area)} px²`;
    return {
      ...next,
      adjacent,
      overlaps,
      reason: `合并后房间「${worst.names[0]}」与「${worst.names[1]}」仍重叠 ${areaText}（占较小房间 ${(worst.ratio * 100).toFixed(1)}%），已回滚到合并前状态；请先拖开房间边界再合并`
    };
  }
  return { ...next, ok: true, rooms, adjacent, overlaps: [] };
}

/** 合并后的墙段 ID 映射应用到房间边界引用；被删掉的墙段保留原引用由调用方决定如何拒绝。 */
export function remapRoomWallIds(
  rooms: readonly LayoutRoom[],
  wallIdMap: Readonly<Record<string, string>>
): LayoutRoom[] {
  return rooms.map((room) => (Array.isArray(room.wallIds) && room.wallIds.length > 0
    ? { ...room, wallIds: room.wallIds.map((id) => wallIdMap[id] ?? id) }
    : room));
}

/** 校验墙图完整性：节点引用、悬空墙端与房间闭环。返回可直接展示的问题列表。 */
export function validateLayoutWallGraph(
  graph: LayoutWallGraphState,
  rooms: readonly LayoutRoom[] = []
): string[] {
  const errors: string[] = [];
  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push(`墙节点 ID 重复：${node.id}`);
    }
    nodeIds.add(node.id);
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      errors.push(`墙节点坐标无效：${node.id}`);
    }
  }
  const wallIds = new Set<string>();
  const degree = new Map<string, number>();
  for (const wall of graph.walls) {
    if (wallIds.has(wall.id)) {
      errors.push(`墙段 ID 重复：${wall.id}`);
    }
    wallIds.add(wall.id);
    if (!nodeIds.has(wall.a) || !nodeIds.has(wall.b)) {
      errors.push(`墙段 ${wall.id} 引用了不存在的墙节点`);
    }
    if (wall.a === wall.b) {
      errors.push(`墙段 ${wall.id} 两端重合`);
    }
    degree.set(wall.a, (degree.get(wall.a) ?? 0) + 1);
    degree.set(wall.b, (degree.get(wall.b) ?? 0) + 1);
  }
  for (const [nodeId, count] of degree) {
    if (count < 2) {
      errors.push(`墙段在节点 ${nodeId} 处悬空，至少需要两段墙相接`);
    }
  }
  const wallById = new Map(graph.walls.map((wall) => [wall.id, wall]));
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const room of rooms) {
    if (!Array.isArray(room.wallIds) || room.wallIds.length === 0) {
      continue;
    }
    if (!walkRoomLoop(room.wallIds, wallById, nodeById)) {
      errors.push(`房间「${room.name}」的边界墙没有闭合成环`);
    }
  }
  return errors;
}

/** 找出矩形/多边形互相重叠的房间对；重叠会生成穿模墙体，保存前必须拦下。 */
export function findRoomOverlaps(
  rooms: readonly LayoutRoom[],
  options: RoomOverlapOptions = {}
): LayoutRoomOverlap[] {
  return classifyRoomOverlaps(rooms, options)
    .filter((detail) => detail.kind === "overlap")
    .map((detail) => ({ roomIds: detail.roomIds, names: detail.names }));
}

/** 房间重叠的严重程度：`adjacent` 为边界贴合（放行），`overlap` 为真重叠（拦截）。 */
export type RoomOverlapKind = "adjacent" | "overlap";

export interface RoomOverlapDetail extends LayoutRoomOverlap {
  kind: RoomOverlapKind;
  /** 估算的重叠面积（画布像素²）。 */
  area: number;
  /** 重叠面积占较小房间的比例（0..1）。 */
  ratio: number;
  /** 最大穿透深度（画布像素），即重叠带宽度。 */
  width: number;
}

export interface RoomOverlapOptions {
  /** 顶点距对方轮廓不超过该值视为贴合，默认 2px。 */
  vertexTolerancePx?: number;
  /** 重叠面积占较小房间不超过该比例视为贴合，默认 1%。 */
  areaRatio?: number;
  /** 穿透深度不超过半墙厚视为贴合，默认 0（不启用）。 */
  wallHalfThicknessPx?: number;
  /** 用于把面积换算成平方米。 */
  metersPerPixel?: number | null;
}

function polygonAreaPx(points: readonly LayoutPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const one = points[index];
    const two = points[(index + 1) % points.length];
    sum += one.x * two.y - two.x * one.y;
  }
  return Math.abs(sum) / 2;
}

interface OverlapBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function overlapBox(
  one: { points: readonly LayoutPoint[] },
  two: { points: readonly LayoutPoint[] }
): OverlapBox | null {
  const minX = Math.max(Math.min(...one.points.map((p) => p.x)), Math.min(...two.points.map((p) => p.x)));
  const maxX = Math.min(Math.max(...one.points.map((p) => p.x)), Math.max(...two.points.map((p) => p.x)));
  const minY = Math.max(Math.min(...one.points.map((p) => p.y)), Math.min(...two.points.map((p) => p.y)));
  const maxY = Math.min(Math.max(...one.points.map((p) => p.y)), Math.max(...two.points.map((p) => p.y)));
  return maxX <= minX || maxY <= minY ? null : { minX, maxX, minY, maxY };
}

/** 用网格采样估算两个房间轮廓的交集面积，足够支撑贴合 / 真重叠的分级判定。 */
function overlapAreaPx(
  one: { room: LayoutRoom; points: readonly LayoutPoint[] },
  two: { room: LayoutRoom; points: readonly LayoutPoint[] },
  box: OverlapBox
): number {
  const step = 3;
  let count = 0;
  for (let x = box.minX + step / 2; x < box.maxX; x += step) {
    for (let y = box.minY + step / 2; y < box.maxY; y += step) {
      if (pointInRoom({ x, y }, one.room) && pointInRoom({ x, y }, two.room)) {
        count += 1;
      }
    }
  }
  return count * step * step;
}

/**
 * 把互相接触的房间对分成「边界贴合」与「真重叠」。
 *
 * 房间紧挨着画、顶点错开一两像素时，严格判定会把它当成重叠而把保存和合并都卡死。
 * 这里按穿透深度（顶点到对方轮廓的距离）与重叠面积占比分级：贴合放行，只有真正
 * 大面积重叠才拦截。
 */
export function classifyRoomOverlaps(
  rooms: readonly LayoutRoom[],
  options: RoomOverlapOptions = {}
): RoomOverlapDetail[] {
  const tolerance = options.vertexTolerancePx ?? 2;
  const ratioLimit = options.areaRatio ?? 0.01;
  const halfWall = options.wallHalfThicknessPx ?? 0;
  const outlines = rooms
    .map((room) => ({ room, points: roomOutline(room) }))
    .filter((entry) => entry.points.length >= 3);
  const details: RoomOverlapDetail[] = [];
  for (let first = 0; first < outlines.length; first += 1) {
    for (let second = first + 1; second < outlines.length; second += 1) {
      const one = outlines[first];
      const two = outlines[second];
      const penetrations: number[] = [];
      for (const point of one.points) {
        if (!pointInRoom(point, two.room)) {
          continue;
        }
        let depth = Number.POSITIVE_INFINITY;
        for (let index = 0; index < two.points.length; index += 1) {
          depth = Math.min(depth, distanceToSegment(point, two.points[index], two.points[(index + 1) % two.points.length]));
        }
        if (Number.isFinite(depth) && depth > 0) {
          penetrations.push(depth);
        }
      }
      for (const point of two.points) {
        if (!pointInRoom(point, one.room)) {
          continue;
        }
        let depth = Number.POSITIVE_INFINITY;
        for (let index = 0; index < one.points.length; index += 1) {
          depth = Math.min(depth, distanceToSegment(point, one.points[index], one.points[(index + 1) % one.points.length]));
        }
        if (Number.isFinite(depth) && depth > 0) {
          penetrations.push(depth);
        }
      }
      const box = overlapBox(one, two);
      const area = box ? overlapAreaPx(one, two, box) : 0;
      // 只共享一条边、没有面积的接触不算重叠。
      if (!box && penetrations.length === 0) {
        continue;
      }
      const smaller = Math.min(polygonAreaPx(one.points), polygonAreaPx(two.points));
      const ratio = smaller > 0 ? area / smaller : penetrations.length > 0 ? 1 : 0;
      // 重叠带宽度：有顶点穿入时取最大穿透深度，只有边交叉时取交集包围盒的短边。
      const width = penetrations.length > 0
        ? Math.max(...penetrations)
        : box
          ? Math.min(box.maxX - box.minX, box.maxY - box.minY)
          : 0;
      if (area <= 0 && penetrations.length === 0) {
        continue;
      }
      const kind: RoomOverlapKind = width <= tolerance || width <= halfWall || ratio <= ratioLimit
        ? "adjacent"
        : "overlap";
      details.push({
        roomIds: [one.room.id, two.room.id],
        names: [one.room.name, two.room.name],
        kind,
        area,
        ratio,
        width
      });
    }
  }
  return details;
}

export type RuleOperator = "eq" | "neq" | "gt" | "lt";

export interface RuleCondition {
  entityId: string;
  operator: RuleOperator;
  value: string | number;
}

/** 条件分组：当前只支持顶层 AND，logic 预留给后续 OR 组合。 */
export interface RuleConditionGroup {
  logic: "and" | "or";
  conditions: RuleCondition[];
}

export type RuleTriggerType = "state" | "time";
export type RuleTimeKind = "clock" | "sun";
export type RuleSunEvent = "sunrise" | "sunset";

/**
 * 时间触发配置。
 * clock：每天固定本地时间，at 为 HH:MM。
 * sun：日出/日落，at 为 sunrise/sunset，offsetMinutes 为前后偏移（可为负）。
 */
export interface RuleTimeTrigger {
  kind: RuleTimeKind;
  at: string;
  offsetMinutes?: number;
}

export interface RuleAction {
  entityId: string;
  service: string;
  params: Record<string, unknown>;
}

export interface RuleDefinition {
  id: string;
  name: string;
  /**
   * 兼容字段：旧规则只有单条件，始终保存第一个条件。
   * 新规则同时写入 conditions，评估顺序为 conditions > conditionGroups > condition。
   */
  condition: RuleCondition;
  /** 多条件（AND）；缺省时回退到 condition。 */
  conditions?: RuleCondition[];
  /** 预留的组合条件结构，供后续 OR 使用；当前评估按其中条件全部满足处理。 */
  conditionGroups?: RuleConditionGroup[];
  /** 触发方式：state 为实体状态变化，time 为定时/日出日落。 */
  triggerType?: RuleTriggerType;
  timeTrigger?: RuleTimeTrigger | null;
  action: RuleAction;
  mode: "suggest" | "auto";
  enabled: boolean;
  grantedBy: string | null;
  createdAt: string;
}

export type RuleRunStatus = "suggested" | "executed" | "blocked" | "error" | "skipped";

export interface RuleRun {
  id: string;
  ruleId: string;
  status: RuleRunStatus;
  detail: string;
  /** 本次评估由实体状态变化还是时间触发引起。 */
  trigger?: RuleTriggerType;
  /** 本次评估中实际命中的条件，便于追溯多条件规则。 */
  matchedConditions?: RuleCondition[];
  createdAt: string;
}

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

/** 场景动作：与规则动作共用实体、动作与参数结构，执行时走同一个命令执行器。 */
export interface SceneAction {
  entityId: string;
  service: string;
  params: Record<string, unknown>;
}

export interface Scene {
  id: string;
  name: string;
  sortOrder: number;
  actions: SceneAction[];
  createdAt: string;
  updatedAt: string;
}

export type SceneRunStatus = "completed" | "partial" | "failed";

export interface SceneActionResult {
  entityId: string;
  service: string;
  status: CommandStatus;
  detail: string;
  ticketId: string;
}

export interface SceneRun {
  id: string;
  sceneId: string;
  sceneName: string;
  status: SceneRunStatus;
  detail: string;
  results: SceneActionResult[];
  createdAt: string;
}

export type NotificationKind =
  | "device-offline"
  | "device-online"
  | "rule-error"
  | "lock-opened"
  | "command-rejected";

export interface NotificationEvent {
  id: number;
  kind: NotificationKind;
  title: string;
  detail: string;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationList {
  items: NotificationEvent[];
  unread: number;
}

export type BackupSchedule = "off" | "daily" | "weekly" | "interval";

export interface BackupSettings {
  schedule: BackupSchedule;
  intervalHours: number;
  retention: number;
  /** null 表示使用数据卷内默认目录 `<dataDir>/backups`。 */
  directory: string | null;
}

export interface BackupFileInfo {
  name: string;
  path: string;
  size: number;
  version: string;
  createdAt: string;
  kind: "auto" | "manual";
}

export interface BackupOverview {
  settings: BackupSettings;
  /** 实际使用的备份目录（默认目录会被解析为绝对路径）。 */
  directory: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  items: BackupFileInfo[];
}

export interface HaSettings {
  url: string;
  token: string;
  mode: "live" | "mock";
  allowedTargets: string[];
}

export interface PublicHaSettings {
  url: string;
  mode: "live" | "mock";
  allowedTargets: string[];
  configured: boolean;
}

/** 日出日落触发所需的本地位置；timezone 为 IANA 时区名。 */
export interface LocationSettings {
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface PublicLocationSettings extends LocationSettings {
  configured: boolean;
}

/** AI 模型服务设置。apiKey 只保存在服务端，不返回前端。 */
export interface AiSettings {
  /** 模型服务类型，例如 openai-compatible；用于选择 provider 实现。 */
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface PublicAiSettings {
  provider: string;
  baseUrl: string;
  model: string;
  configured: boolean;
}

/** 备份文件中的本地账号（网关账号由 fnOS 维护，不导出）。 */
export interface BackupUser {
  id: string;
  username: string;
  passwordHash: string;
  role: Role;
  disabled: boolean;
  createdAt: string;
}

export interface BackupBundle {
  format: "homepivot-backup";
  /** 导出时的数据库 schema 版本。导入端只接受不高于自身版本的备份。 */
  schemaVersion: number;
  /** 备份依赖的布局能力；旧版本前端/服务端遇到未知能力会拒绝导入，避免把多边形按外接矩形误显示。 */
  features?: string[];
  appVersion: string;
  createdAt: string;
  data: {
    settings: HaSettings;
    /** 0.4.0 起导出；旧备份没有该字段时导入端按默认位置处理。 */
    location?: LocationSettings;
    users: BackupUser[];
    layouts: FloorLayout[];
    rules: RuleDefinition[];
    layoutImage: {
      contentType: string;
      data: string;
    } | null;
  };
}
