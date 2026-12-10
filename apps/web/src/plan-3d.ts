import {
  roomAreaSquareMeters,
  roomLabelPoint,
  roomOutline,
  type LayoutRoom
} from "../../../packages/shared/src/index";

/**
 * 2D 户型到 3D 轴测图的纯几何转换。
 *
 * 这里不引入 three.js 等运行时依赖：把房间轮廓挤出成墙、把设备落点抬到悬浮高度，
 * 再用正交轴测投影成 SVG 多边形。配色与光照交给 CSS 变量，随亮/暗主题自动切换。
 */

export interface Plan3DDeviceInput {
  entityId: string;
  x: number;
  y: number;
}

export interface Plan3DLayoutInput {
  width: number;
  height: number;
  rooms: LayoutRoom[];
  devices: Plan3DDeviceInput[];
  calibration?: { metersPerPixel: number } | null;
  scale?: number | null;
}

export interface Plan3DPoint {
  x: number;
  y: number;
}

export interface Plan3DFace {
  points: string;
  className: string;
}

export interface Plan3DRoom {
  id: string;
  name: string;
  areaM2: number | null;
  floor: string;
  walls: Plan3DFace[];
  outline: string;
  label: Plan3DPoint;
}

export interface Plan3DDevice {
  entityId: string;
  base: Plan3DPoint;
  tip: Plan3DPoint;
  haloRadius: number;
  label: Plan3DPoint;
}

export interface Plan3DScene {
  viewBox: string;
  rooms: Plan3DRoom[];
  devices: Plan3DDevice[];
  wallHeight: number;
  deviceHeight: number;
  metersPerPixel: number | null;
}

const COS30 = Math.sqrt(3) / 2;

/** 正交轴测投影：z 越大在屏幕上越靠上。 */
export function projectPoint(x: number, y: number, z = 0): Plan3DPoint {
  return {
    x: (x - y) * COS30,
    y: (x + y) * 0.5 - z
  };
}

function pointsString(points: Plan3DPoint[]): string {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

/** 按边的走向复用四类墙面配色；多边形每条边都会生成一面墙。 */
function wallClassName(dx: number, dy: number): string {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "room-3d-wall-north" : "room-3d-wall-south";
  }
  return dy >= 0 ? "room-3d-wall-east" : "room-3d-wall-west";
}

function metersPerPixel(layout: Plan3DLayoutInput): number | null {
  const value = layout.calibration?.metersPerPixel ?? layout.scale ?? null;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function sceneBounds(layout: Plan3DLayoutInput, wallHeight: number, deviceHeight: number): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const xs: number[] = [];
  const ys: number[] = [];
  const track = (point: Plan3DPoint): void => {
    xs.push(point.x);
    ys.push(point.y);
  };
  track(projectPoint(0, 0, 0));
  track(projectPoint(layout.width, 0, wallHeight));
  track(projectPoint(0, layout.height, wallHeight));
  track(projectPoint(layout.width, layout.height, 0));
  for (const room of layout.rooms) {
    // 自由形状必须遍历全部顶点，不能只看外接框四角。
    for (const point of roomOutline(room)) {
      track(projectPoint(point.x, point.y, 0));
      track(projectPoint(point.x, point.y, wallHeight));
    }
  }
  for (const device of layout.devices) {
    track(projectPoint(device.x, device.y, deviceHeight));
  }
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys)
  };
}

export function buildPlan3D(layout: Plan3DLayoutInput): Plan3DScene {
  const width = Number.isFinite(layout.width) && layout.width > 0 ? layout.width : 1000;
  const height = Number.isFinite(layout.height) && layout.height > 0 ? layout.height : 700;
  const shortSide = Math.min(width, height);
  const wallHeight = Math.max(40, Math.min(90, shortSide * 0.1));
  const deviceHeight = wallHeight + Math.max(30, shortSide * 0.06);
  const mpp = metersPerPixel(layout);

  // 深度越小（x+y 越小）在屏幕上越靠上，先画远处，保证近处房间覆盖远处。
  const roomDepth = (room: LayoutRoom): number => {
    const points = roomOutline(room);
    return points.length === 0 ? room.x + room.y : Math.max(...points.map((point) => point.x + point.y));
  };
  const sortedRooms = [...layout.rooms].sort((a, b) => roomDepth(a) - roomDepth(b));

  const rooms: Plan3DRoom[] = sortedRooms.map((room) => {
    const corners = roomOutline(room);
    const floorPoints = corners.map((corner) => projectPoint(corner.x, corner.y, 0));
    const topPoints = corners.map((corner) => projectPoint(corner.x, corner.y, wallHeight));
    const walls: Plan3DFace[] = corners.map((corner, index) => {
      const next = (index + 1) % corners.length;
      const following = corners[next];
      return {
        points: pointsString([floorPoints[index], floorPoints[next], topPoints[next], topPoints[index]]),
        className: wallClassName(following.x - corner.x, following.y - corner.y)
      };
    });
    const label = roomLabelPoint(room);
    const center = projectPoint(label.x, label.y, wallHeight * 0.55);
    return {
      id: room.id,
      name: room.name,
      areaM2: roomAreaSquareMeters(room, mpp),
      floor: pointsString(floorPoints),
      walls,
      outline: pointsString(topPoints),
      label: center
    };
  });

  const devices: Plan3DDevice[] = [...layout.devices]
    .sort((a, b) => (a.x + a.y) - (b.x + b.y))
    .map((device) => {
      const base = projectPoint(device.x, device.y, 0);
      const tip = projectPoint(device.x, device.y, deviceHeight);
      return {
        entityId: device.entityId,
        base,
        tip,
        haloRadius: Math.max(9, shortSide * 0.016),
        label: { x: tip.x + 16, y: tip.y + 4 }
      };
    });

  const bounds = sceneBounds({ ...layout, width, height }, wallHeight, deviceHeight);
  const padding = Math.max(40, shortSide * 0.08);
  const viewBox = [
    (bounds.minX - padding).toFixed(1),
    (bounds.minY - padding).toFixed(1),
    (bounds.maxX - bounds.minX + padding * 2).toFixed(1),
    (bounds.maxY - bounds.minY + padding * 2).toFixed(1)
  ].join(" ");

  return { viewBox, rooms, devices, wallHeight, deviceHeight, metersPerPixel: mpp };
}
