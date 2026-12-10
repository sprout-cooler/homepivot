import { roomAreaSquareMeters } from "../../../packages/shared/src/index";

/**
 * 2D 户型到 3D 轴测图的纯几何转换。
 *
 * 这里不引入 three.js 等运行时依赖：把房间矩形挤出成墙、把设备落点抬到悬浮高度，
 * 再用正交轴测投影成 SVG 多边形。配色与光照交给 CSS 变量，随亮/暗主题自动切换。
 */

export interface Plan3DRoomInput {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Plan3DDeviceInput {
  entityId: string;
  x: number;
  y: number;
}

export interface Plan3DLayoutInput {
  width: number;
  height: number;
  rooms: Plan3DRoomInput[];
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
    for (const [x, y] of [
      [room.x, room.y],
      [room.x + room.width, room.y],
      [room.x + room.width, room.y + room.height],
      [room.x, room.y + room.height]
    ]) {
      track(projectPoint(x, y, wallHeight));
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
  const sortedRooms = [...layout.rooms].sort(
    (a, b) => (a.x + a.y + a.width + a.height) - (b.x + b.y + b.width + b.height)
  );

  const rooms: Plan3DRoom[] = sortedRooms.map((room) => {
    const corners = [
      { x: room.x, y: room.y },
      { x: room.x + room.width, y: room.y },
      { x: room.x + room.width, y: room.y + room.height },
      { x: room.x, y: room.y + room.height }
    ];
    const floorPoints = corners.map((corner) => projectPoint(corner.x, corner.y, 0));
    const topPoints = corners.map((corner) => projectPoint(corner.x, corner.y, wallHeight));
    const wallNames = ["room-3d-wall-north", "room-3d-wall-east", "room-3d-wall-south", "room-3d-wall-west"];
    const walls: Plan3DFace[] = corners.map((_, index) => {
      const next = (index + 1) % corners.length;
      return {
        points: pointsString([floorPoints[index], floorPoints[next], topPoints[next], topPoints[index]]),
        className: wallNames[index]
      };
    });
    const center = projectPoint(room.x + room.width / 2, room.y + room.height / 2, wallHeight * 0.55);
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
