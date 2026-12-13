import {
  buildSceneModel,
  wallEndExtensions,
  wallPanelsFor,
  wallPointAt,
  wallTopAt,
  wallTopHeights,
  type SceneDeviceInput,
  type SceneOpening,
  type SceneLayoutInput,
  type ScenePanel,
  type ScenePoint,
  type SceneWall,
  type WallEndExtension,
  type WallTop
} from "./scene-model";
import type { LayoutRoomOverlap } from "../../../packages/shared/src/index";

/**
 * 2D 户型到 3D 轴测图的纯几何转换。
 *
 * 几何来自渲染无关的 SceneModel（去重墙图、墙板、洞口、设备落点），
 * 这里只负责正交轴测投影与画家算法排序，再用 SVG 多边形绘制。
 * WebGL 预览复用同一份 SceneModel，两种渲染不会出现几何偏差。
 */

export type Plan3DDeviceInput = SceneDeviceInput;
export type Plan3DLayoutInput = SceneLayoutInput;

export interface Plan3DPoint {
  x: number;
  y: number;
}

export interface Plan3DFace {
  id: string;
  points: string;
  className: string;
  /** 画家算法排序键：越小越远，先绘制。 */
  depth: number;
}

export interface Plan3DRoom {
  id: string;
  name: string;
  areaM2: number | null;
  label: Plan3DPoint;
}

export interface Plan3DDevice {
  entityId: string;
  base: Plan3DPoint;
  tip: Plan3DPoint;
  haloRadius: number;
  /** 独立大命中区半径，触屏也容易点中。 */
  hitRadius: number;
  label: Plan3DPoint;
  /** 标签相对设备的位置；密集时改为向左，避免压在相邻设备上。 */
  labelSide: "right" | "left";
  /** 标签展示策略：密集区域只在该设备悬停或选中时显示。 */
  labelMode: "always" | "hover";
  depth: number;
}

export interface Plan3DUnattachedOpening {
  id: string;
  kind: "door" | "window";
  point: Plan3DPoint;
}

export interface Plan3DScene {
  viewBox: string;
  faces: Plan3DFace[];
  rooms: Plan3DRoom[];
  devices: Plan3DDevice[];
  unattached: Plan3DUnattachedOpening[];
  warnings: string[];
  wallHeight: number;
  wallThickness: number;
  deviceHeight: number;
  metersPerPixel: number | null;
  overlaps: LayoutRoomOverlap[];
  /** 因密集而降级为悬停显示标签的设备数量。 */
  denseLabels: number;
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

/** 按面朝向复用四类墙面配色，保证同一房间的墙体有明暗层次。 */
function wallClassName(dx: number, dy: number): string {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? "room-3d-wall-north" : "room-3d-wall-south";
  }
  return dy >= 0 ? "room-3d-wall-east" : "room-3d-wall-west";
}

function planDepth(points: Plan3DPoint[]): number {
  return points.reduce((max, point) => Math.max(max, point.x + point.y), Number.NEGATIVE_INFINITY);
}

interface ScenePointZ extends Plan3DPoint {
  z: number;
}

function quadrilateral(a: ScenePointZ, b: ScenePointZ, c: ScenePointZ, d: ScenePointZ): string {
  return pointsString([a, b, c, d].map((point) => projectPoint(point.x, point.y, point.z)));
}

function wallFaces(
  wall: SceneWall,
  panels: ScenePanel[],
  extension: WallEndExtension
): Plan3DFace[] {
  const half = wall.thickness / 2;
  const faces: Plan3DFace[] = [];
  panels.forEach((panel, index) => {
    // 阳角/T 接补到邻墙远侧面，和 WebGL 的端头收口保持一致。
    const u0 = panel.u0 <= 0.5 ? panel.u0 - extension.start : panel.u0;
    const u1 = panel.u1 >= wall.length - 0.5 ? panel.u1 + extension.end : panel.u1;
    const z0 = panel.z0;
    // 顶面沿墙线斜切：两端各取墙板自己的 z1 / z1End。
    const z1 = panel.z1;
    const z1End = panel.z1End ?? z1;
    const corners = [
      wallPointAt(wall, u0, -half),
      wallPointAt(wall, u1, -half),
      wallPointAt(wall, u1, half),
      wallPointAt(wall, u0, half)
    ];
    const bottom = corners.map((corner) => ({ ...corner, z: z0 } as ScenePointZ));
    // 收口段沿用墙板端部高度（与斜切顶面在端点处等高），不会多出墙耳。
    const topCorners = [
      { ...corners[0], z: z1 },
      { ...corners[1], z: z1End },
      { ...corners[2], z: z1End },
      { ...corners[3], z: z1 }
    ] as ScenePointZ[];
    const depth = planDepth(corners);
    const shared = wall.kind === "shared" ? " room-3d-wall-shared" : "";
    const sideA = wallClassName(-wall.normal.x, -wall.normal.y);
    const sideB = wallClassName(wall.normal.x, wall.normal.y);
    const base = `${wall.id}-p${index}`;

    faces.push({
      id: `${base}-a`,
      points: quadrilateral(bottom[0], bottom[1], topCorners[1], topCorners[0]),
      className: `room-3d-wall ${sideA}${shared}`,
      depth
    });
    faces.push({
      id: `${base}-b`,
      points: quadrilateral(bottom[3], bottom[2], topCorners[2], topCorners[3]),
      className: `room-3d-wall ${sideB}${shared}`,
      depth: depth + 0.001
    });
    // 剖切后的墙顶始终补一个盖面，斜切处也有厚度。
    faces.push({
      id: `${base}-top`,
      points: quadrilateral(topCorners[0], topCorners[1], topCorners[2], topCorners[3]),
      className: "room-3d-wall-top",
      depth: depth + 0.002
    });
    if (z0 > 0.5) {
      faces.push({
        id: `${base}-sill`,
        points: quadrilateral(bottom[0], bottom[3], bottom[2], bottom[1]),
        className: "room-3d-wall-sill",
        depth
      });
    }
  });
  return faces;
}

function openingFaces(opening: SceneOpening, wall: SceneWall, top: WallTop): Plan3DFace[] {
  const sill = Math.min(opening.sill, Math.max(top.start, top.end));
  const head = Math.min(opening.head, wallTopAt(top, wall, (opening.u0 + opening.u1) / 2));
  if (head - sill < 0.5) {
    return [];
  }
  const left = wallPointAt(wall, opening.u0, 0);
  const right = wallPointAt(wall, opening.u1, 0);
  const depth = Math.max(left.x + left.y, right.x + right.y) + 0.004;
  const bottomLeft: ScenePointZ = { ...left, z: sill };
  const bottomRight: ScenePointZ = { ...right, z: sill };
  const topRight: ScenePointZ = { ...right, z: head };
  const topLeft: ScenePointZ = { ...left, z: head };
  if (opening.kind === "door") {
    return [{
      id: `${opening.id}-leaf`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-door",
      depth
    }];
  }
  return [
    {
      id: `${opening.id}-glass`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-glass",
      depth
    },
    {
      id: `${opening.id}-frame`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-frame",
      depth: depth + 0.001
    }
  ];
}

function sortFaces(faces: Plan3DFace[]): Plan3DFace[] {
  return faces.sort((left, right) => left.depth - right.depth || left.id.localeCompare(right.id));
}

/**
 * 用户摆放的家具：按米制尺寸挤出成长方体，输出顶面与四个侧面。
 * 与 WebGL 版本共用 SceneModel.furniture，低端设备回退 SVG 时家具不会消失。
 */
function furnitureFaces(model: ReturnType<typeof buildSceneModel>): Plan3DFace[] {
  const faces: Plan3DFace[] = [];
  const scale = model.unitScale > 0 ? model.unitScale : 0.02;
  for (const item of model.furniture) {
    const halfW = (item.widthM / scale) / 2;
    const halfD = (item.depthM / scale) / 2;
    const height = Math.max(1, item.heightM / scale);
    const angle = (item.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const corner = (dx: number, dy: number, z: number): ScenePointZ => ({
      x: item.x + dx * cos - dy * sin,
      y: item.y + dx * sin + dy * cos,
      z
    });
    const bottom = [
      corner(-halfW, -halfD, 0),
      corner(halfW, -halfD, 0),
      corner(halfW, halfD, 0),
      corner(-halfW, halfD, 0)
    ];
    const top = [
      corner(-halfW, -halfD, height),
      corner(halfW, -halfD, height),
      corner(halfW, halfD, height),
      corner(-halfW, halfD, height)
    ];
    const depth = planDepth(bottom);
    faces.push({
      id: `${item.id}-top`,
      points: quadrilateral(top[0], top[1], top[2], top[3]),
      className: "room-3d-furniture-top",
      depth: depth + 0.003
    });
    for (let index = 0; index < 4; index += 1) {
      const next = (index + 1) % 4;
      faces.push({
        id: `${item.id}-side-${index}`,
        points: quadrilateral(bottom[index], bottom[next], top[next], top[index]),
        className: "room-3d-furniture-side",
        depth: depth + 0.002
      });
    }
  }
  return faces;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function trackPoint(bounds: Bounds, point: Plan3DPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

interface DeviceLabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlapsAny(box: DeviceLabelBox, placed: readonly DeviceLabelBox[]): boolean {
  return placed.some((other) => (
    box.x < other.x + other.width
    && box.x + box.width > other.x
    && box.y < other.y + other.height
    && box.y + box.height > other.y
  ));
}

/**
 * 设备标签错位策略：优先放右侧，左右都占用时错行，仍放不下则降级为
 * 悬停显示，避免标签互相覆盖；返回的 boxes 用于后续设备继续避让。
 */
export function layoutDeviceLabels(
  tips: ReadonlyArray<Plan3DPoint>,
  metrics: { width: number; height: number; gap: number; rowGap: number }
): Array<{ label: Plan3DPoint; side: "right" | "left"; mode: "always" | "hover" }> {
  const placed: DeviceLabelBox[] = [];
  const result: Array<{ label: Plan3DPoint; side: "right" | "left"; mode: "always" | "hover" }> = [];
  for (const tip of tips) {
    const rows = [0, metrics.rowGap, metrics.rowGap * 2];
    let chosen: { label: Plan3DPoint; side: "right" | "left"; mode: "always" | "hover" } | null = null;
    for (const row of rows) {
      for (const side of ["right", "left"] as const) {
        const y = tip.y + metrics.gap + row;
        const x = side === "right" ? tip.x + metrics.gap : tip.x - metrics.gap - metrics.width;
        const box: DeviceLabelBox = { x, y: y - metrics.height + 3, width: metrics.width, height: metrics.height };
        if (!overlapsAny(box, placed)) {
          placed.push(box);
          chosen = { label: { x: side === "right" ? tip.x + metrics.gap : tip.x - metrics.gap, y }, side, mode: "always" };
          break;
        }
      }
      if (chosen) {
        break;
      }
    }
    if (!chosen) {
      chosen = { label: { x: tip.x + metrics.gap, y: tip.y + metrics.gap }, side: "right", mode: "hover" };
    }
    result.push(chosen);
  }
  return result;
}

export interface Plan3DOptions {
  /** 剖切判断使用的相机方向；缺省为固定轴测方向。 */
  cameraDir?: ScenePoint;
  /** 是否启用动态剖切；默认关闭，墙按真实墙高完整渲染。 */
  cutaway?: boolean;
}

export function buildPlan3D(layout: Plan3DLayoutInput, options: Plan3DOptions = {}): Plan3DScene {
  const model = buildSceneModel(layout, { cameraDir: options.cameraDir, cutaway: options.cutaway });
  const width = model.width;
  const height = model.height;
  const shortSide = Math.min(width, height);

  const bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY
  };

  const faces: Plan3DFace[] = [];
  const rooms: Plan3DRoom[] = model.rooms.map((room) => {
    const floor = room.outline.map((corner) => projectPoint(corner.x, corner.y, 0));
    for (const point of floor) {
      trackPoint(bounds, point);
    }
    // 观察包围盒仍按完整墙高计算，剖切只影响墙体本身，避免相机取景跳动。
    for (const corner of room.outline) {
      trackPoint(bounds, projectPoint(corner.x, corner.y, model.wallHeight));
    }
    faces.push({
      id: `${room.id}-floor`,
      points: pointsString(floor),
      className: "room-3d-floor",
      depth: planDepth(room.outline)
    });
    return {
      id: room.id,
      name: room.name,
      areaM2: room.areaM2,
      label: projectPoint(room.label.x, room.label.y, model.wallHeight * 0.55)
    };
  });

  const tops = wallTopHeights(model.walls, model.cutaway, model.bounds);
  const extensions = wallEndExtensions(model.walls);
  for (const wall of model.walls) {
    const top = tops.get(wall.id) ?? { start: wall.height, end: wall.height };
    const panels = wallPanelsFor(wall, top);
    for (const face of wallFaces(wall, panels, extensions.get(wall.id) ?? { start: 0, end: 0 })) {
      faces.push(face);
    }
    for (const opening of wall.openings) {
      for (const face of openingFaces(opening, wall, top)) {
        faces.push(face);
      }
    }
    for (const corner of [wall.a, wall.b]) {
      trackPoint(bounds, projectPoint(corner.x, corner.y, model.wallHeight));
      trackPoint(bounds, projectPoint(corner.x, corner.y, 0));
    }
  }

  for (const face of furnitureFaces(model)) {
    faces.push(face);
  }

  sortFaces(faces);
  const labelMetrics = {
    width: Math.max(56, shortSide * 0.16),
    height: Math.max(13, shortSide * 0.026),
    gap: Math.max(12, shortSide * 0.028),
    rowGap: Math.max(15, shortSide * 0.03)
  };
  const projected = model.devices.map((device) => ({
    device,
    base: projectPoint(device.x, device.y, 0),
    tip: projectPoint(device.x, device.y, model.deviceHeight)
  }));
  const labels = layoutDeviceLabels(projected.map((item) => item.tip), labelMetrics);

  const devices: Plan3DDevice[] = projected.map((item, index) => {
    trackPoint(bounds, item.base);
    trackPoint(bounds, item.tip);
    trackPoint(bounds, labels[index].label);
    trackPoint(bounds, { x: item.tip.x, y: item.tip.y - labelMetrics.height });
    return {
      entityId: item.device.entityId,
      base: item.base,
      tip: item.tip,
      haloRadius: Math.max(10, shortSide * 0.018),
      hitRadius: Math.max(26, shortSide * 0.042),
      label: labels[index].label,
      labelSide: labels[index].side,
      labelMode: labels[index].mode,
      depth: item.device.depth
    };
  });

  const unattachedOpenings: Plan3DUnattachedOpening[] = model.unattached.map((opening) => ({
    id: opening.id,
    kind: opening.kind,
    point: projectPoint(opening.anchor.x, opening.anchor.y, model.wallHeight * 0.5)
  }));

  trackPoint(bounds, projectPoint(0, 0, 0));
  trackPoint(bounds, projectPoint(width, 0, model.wallHeight));
  trackPoint(bounds, projectPoint(0, height, model.wallHeight));
  trackPoint(bounds, projectPoint(width, height, 0));

  const padding = Math.max(40, shortSide * 0.08);
  const viewBox = [
    (bounds.minX - padding).toFixed(1),
    (bounds.minY - padding).toFixed(1),
    (bounds.maxX - bounds.minX + padding * 2).toFixed(1),
    (bounds.maxY - bounds.minY + padding * 2).toFixed(1)
  ].join(" ");

  return {
    viewBox,
    faces,
    rooms,
    devices,
    unattached: unattachedOpenings,
    warnings: model.warnings,
    wallHeight: model.wallHeight,
    wallThickness: model.wallThickness,
    deviceHeight: model.deviceHeight,
    metersPerPixel: model.metersPerPixel,
    overlaps: model.overlaps,
    denseLabels: devices.filter((device) => device.labelMode === "hover").length
  };
}
