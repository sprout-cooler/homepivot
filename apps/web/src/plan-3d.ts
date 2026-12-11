import {
  DEFAULT_WALL_HEIGHT_M,
  DEFAULT_WALL_THICKNESS_M,
  buildLayoutWalls,
  resolveOpenings,
  roomAreaSquareMeters,
  roomLabelPoint,
  roomOutline,
  type LayoutOpening,
  type LayoutRoom,
  type LayoutRoomOverlap,
  type LayoutWall,
  type ResolvedLayoutOpening
} from "../../../packages/shared/src/index";

/**
 * 2D 户型到 3D 轴测图的纯几何转换。
 *
 * 这里不引入 three.js 等运行时依赖：先由房间轮廓派生去重墙图（共享墙只生成一次），
 * 再按墙厚挤出墙板、按门窗洞口切分墙板，最后用正交轴测投影成 SVG 多边形。
 * 所有面片进入同一个按深度排序的列表，避免房间/墙体互相穿插。
 * 配色与光照交给 CSS 变量，随亮/暗主题自动切换。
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
  openings?: LayoutOpening[] | null;
  wallHeightM?: number | null;
  wallThicknessM?: number | null;
  calibration?: { metersPerPixel: number } | null;
  scale?: number | null;
}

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

function metersPerPixel(layout: Plan3DLayoutInput): number | null {
  const value = layout.calibration?.metersPerPixel ?? layout.scale ?? null;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

interface LocalPoint {
  u: number;
  offset: number;
}

function wallLocalToPlan(wall: LayoutWall, point: LocalPoint): Plan3DPoint {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = wall.length || 1;
  return {
    x: wall.a.x + (dx / length) * point.u + wall.normal.x * point.offset,
    y: wall.a.y + (dy / length) * point.u + wall.normal.y * point.offset
  };
}

function planDepth(points: Plan3DPoint[]): number {
  return points.reduce((max, point) => Math.max(max, point.x + point.y), Number.NEGATIVE_INFINITY);
}

interface ScenePoint extends Plan3DPoint {
  z: number;
}

function quadrilateral(a: ScenePoint, b: ScenePoint, c: ScenePoint, d: ScenePoint): string {
  return pointsString([a, b, c, d].map((point) => projectPoint(point.x, point.y, point.z)));
}

interface WallPanel {
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

/**
 * 把一面墙按洞口切分成若干矩形墙板：洞口左右保留整高墙板，
 * 洞口上方保留过梁、下方保留窗台。洞口超出墙长的部分会被裁剪。
 */
function wallPanels(length: number, openings: ResolvedLayoutOpening[], wallHeight: number): WallPanel[] {
  const sorted = [...openings]
    .map((opening) => {
      const half = opening.width / 2;
      const center = clamp(opening.distance, half, Math.max(half, length - half));
      const sill = clamp(opening.sill, 0, wallHeight);
      const head = clamp(opening.sill + opening.height, sill + 6, wallHeight);
      return { u0: clamp(center - half, 0, length), u1: clamp(center + half, 0, length), sill, head };
    })
    .filter((opening) => opening.u1 - opening.u0 > 1)
    .sort((left, right) => left.u0 - right.u0);

  const panels: WallPanel[] = [];
  let cursor = 0;
  for (const opening of sorted) {
    const u0 = Math.max(opening.u0, cursor);
    if (u0 > cursor + 0.5) {
      panels.push({ u0: cursor, u1: u0, z0: 0, z1: wallHeight });
    }
    if (opening.sill > 0.5) {
      panels.push({ u0, u1: opening.u1, z0: 0, z1: opening.sill });
    }
    if (wallHeight - opening.head > 0.5) {
      panels.push({ u0, u1: opening.u1, z0: opening.head, z1: wallHeight });
    }
    cursor = Math.max(cursor, opening.u1);
  }
  if (length - cursor > 0.5) {
    panels.push({ u0: cursor, u1: length, z0: 0, z1: wallHeight });
  }
  return panels;
}

function wallFaces(
  wall: LayoutWall,
  panels: WallPanel[],
  thickness: number,
  wallHeight: number
): Plan3DFace[] {
  const half = thickness / 2;
  const faces: Plan3DFace[] = [];
  panels.forEach((panel, index) => {
    const corners = [
      wallLocalToPlan(wall, { u: panel.u0, offset: -half }),
      wallLocalToPlan(wall, { u: panel.u1, offset: -half }),
      wallLocalToPlan(wall, { u: panel.u1, offset: half }),
      wallLocalToPlan(wall, { u: panel.u0, offset: half })
    ];
    const bottom = corners.map((corner) => ({ ...corner, z: panel.z0 } as ScenePoint));
    const top = corners.map((corner) => ({ ...corner, z: panel.z1 } as ScenePoint));
    const depth = planDepth(corners);
    const shared = wall.kind === "shared" ? " room-3d-wall-shared" : "";
    const sideA = wallClassName(-wall.normal.x, -wall.normal.y);
    const sideB = wallClassName(wall.normal.x, wall.normal.y);
    const base = `${wall.id}-p${index}`;

    faces.push({
      id: `${base}-a`,
      points: quadrilateral(bottom[0], bottom[1], top[1], top[0]),
      className: `room-3d-wall ${sideA}${shared}`,
      depth
    });
    faces.push({
      id: `${base}-b`,
      points: quadrilateral(bottom[3], bottom[2], top[2], top[3]),
      className: `room-3d-wall ${sideB}${shared}`,
      depth: depth + 0.001
    });
    if (panel.z1 >= wallHeight - 0.5) {
      faces.push({
        id: `${base}-top`,
        points: quadrilateral(top[0], top[1], top[2], top[3]),
        className: "room-3d-wall-top",
        depth: depth + 0.002
      });
    }
    if (panel.z0 > 0.5) {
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

function openingFaces(
  opening: ResolvedLayoutOpening,
  wall: LayoutWall,
  wallHeight: number
): Plan3DFace[] {
  const half = opening.width / 2;
  const center = clamp(opening.distance, half, Math.max(half, wall.length - half));
  const sill = clamp(opening.sill, 0, wallHeight);
  const head = clamp(opening.sill + opening.height, sill + 6, wallHeight);
  const left = wallLocalToPlan(wall, { u: center - half, offset: 0 });
  const right = wallLocalToPlan(wall, { u: center + half, offset: 0 });
  const depth = Math.max(left.x + left.y, right.x + right.y) + 0.004;
  const bottomLeft: ScenePoint = { ...left, z: sill };
  const bottomRight: ScenePoint = { ...right, z: sill };
  const topRight: ScenePoint = { ...right, z: head };
  const topLeft: ScenePoint = { ...left, z: head };
  if (opening.opening.kind === "door") {
    return [{
      id: `${opening.opening.id}-leaf`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-door",
      depth
    }];
  }
  return [
    {
      id: `${opening.opening.id}-glass`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-glass",
      depth
    },
    {
      id: `${opening.opening.id}-frame`,
      points: quadrilateral(bottomLeft, bottomRight, topRight, topLeft),
      className: "opening-3d-frame",
      depth: depth + 0.001
    }
  ];
}

function sortFaces(faces: Plan3DFace[]): Plan3DFace[] {
  return faces.sort((left, right) => left.depth - right.depth || left.id.localeCompare(right.id));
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

export function buildPlan3D(layout: Plan3DLayoutInput): Plan3DScene {
  const width = Number.isFinite(layout.width) && layout.width > 0 ? layout.width : 1000;
  const height = Number.isFinite(layout.height) && layout.height > 0 ? layout.height : 700;
  const shortSide = Math.min(width, height);
  const mpp = metersPerPixel(layout);

  const wallHeightM = Number.isFinite(layout.wallHeightM) && (layout.wallHeightM as number) > 0
    ? (layout.wallHeightM as number)
    : DEFAULT_WALL_HEIGHT_M;
  const wallThicknessM = Number.isFinite(layout.wallThicknessM) && (layout.wallThicknessM as number) > 0
    ? (layout.wallThicknessM as number)
    : DEFAULT_WALL_THICKNESS_M;
  // 已标定时按米换算；未标定回退到按画布短边推算的展示尺寸。
  const wallHeight = mpp
    ? clamp(wallHeightM / mpp, 24, shortSide * 0.45)
    : clamp(shortSide * 0.1, 40, 90);
  const wallThickness = mpp
    ? clamp(wallThicknessM / mpp, 2, 24)
    : Math.max(4, shortSide * 0.008);
  const deviceHeight = wallHeight + Math.max(30, shortSide * 0.06);

  const graph = buildLayoutWalls(layout.rooms);
  const { resolved, unattached } = resolveOpenings(layout.openings, graph.walls, mpp);
  const openingsByWall = new Map<string, ResolvedLayoutOpening[]>();
  for (const opening of resolved) {
    const list = openingsByWall.get(opening.wall.id);
    if (list) {
      list.push(opening);
    } else {
      openingsByWall.set(opening.wall.id, [opening]);
    }
  }

  const bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY
  };

  const faces: Plan3DFace[] = [];

  const rooms: Plan3DRoom[] = layout.rooms.map((room) => {
    const corners = roomOutline(room);
    const floor = corners.map((corner) => projectPoint(corner.x, corner.y, 0));
    for (const point of floor) {
      trackPoint(bounds, point);
    }
    const rim = corners.map((corner) => projectPoint(corner.x, corner.y, wallHeight));
    for (const point of rim) {
      trackPoint(bounds, point);
    }
    const depth = planDepth(corners);
    faces.push({
      id: `${room.id}-floor`,
      points: pointsString(floor),
      className: "room-3d-floor",
      depth
    });
    faces.push({
      id: `${room.id}-rim`,
      points: pointsString(rim),
      className: "room-3d-outline",
      depth: depth + 0.003
    });
    const label = roomLabelPoint(room);
    return {
      id: room.id,
      name: room.name,
      areaM2: roomAreaSquareMeters(room, mpp),
      label: projectPoint(label.x, label.y, wallHeight * 0.55)
    };
  });

  for (const wall of graph.walls) {
    const wallOpenings = openingsByWall.get(wall.id) ?? [];
    const panels = wallPanels(wall.length, wallOpenings, wallHeight);
    for (const face of wallFaces(wall, panels, wallThickness, wallHeight)) {
      faces.push(face);
    }
    for (const opening of wallOpenings) {
      for (const face of openingFaces(opening, wall, wallHeight)) {
        faces.push(face);
      }
    }
    for (const corner of [wall.a, wall.b]) {
      trackPoint(bounds, projectPoint(corner.x, corner.y, wallHeight));
      trackPoint(bounds, projectPoint(corner.x, corner.y, 0));
    }
  }

  sortFaces(faces);

  const ordered = [...layout.devices].sort((left, right) => (left.x + left.y) - (right.x + right.y));
  const labelMetrics = {
    width: Math.max(56, shortSide * 0.16),
    height: Math.max(13, shortSide * 0.026),
    gap: Math.max(12, shortSide * 0.028),
    rowGap: Math.max(15, shortSide * 0.03)
  };
  const projected = ordered.map((device) => ({
    device,
    base: projectPoint(device.x, device.y, 0),
    tip: projectPoint(device.x, device.y, deviceHeight)
  }));
  const labels = layoutDeviceLabels(projected.map((item) => item.tip), labelMetrics);

  const devices: Plan3DDevice[] = projected.map((item, index) => {
    const depth = item.device.x + item.device.y;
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
      depth
    };
  });

  const unattachedOpenings: Plan3DUnattachedOpening[] = unattached.map((opening) => ({
    id: opening.id,
    kind: opening.kind,
    point: projectPoint(opening.anchor.x, opening.anchor.y, wallHeight * 0.5)
  }));

  trackPoint(bounds, projectPoint(0, 0, 0));
  trackPoint(bounds, projectPoint(width, 0, wallHeight));
  trackPoint(bounds, projectPoint(0, height, wallHeight));
  trackPoint(bounds, projectPoint(width, height, 0));

  const padding = Math.max(40, shortSide * 0.08);
  const viewBox = [
    (bounds.minX - padding).toFixed(1),
    (bounds.minY - padding).toFixed(1),
    (bounds.maxX - bounds.minX + padding * 2).toFixed(1),
    (bounds.maxY - bounds.minY + padding * 2).toFixed(1)
  ].join(" ");

  const warnings = [...graph.warnings];
  if (unattached.length > 0) {
    warnings.push(`有 ${unattached.length} 个门窗未附着到墙体，请在 2D 中拖动到墙边重新挂载`);
  }

  return {
    viewBox,
    faces,
    rooms,
    devices,
    unattached: unattachedOpenings,
    warnings,
    wallHeight,
    wallThickness,
    deviceHeight,
    metersPerPixel: mpp,
    overlaps: graph.overlaps,
    denseLabels: devices.filter((device) => device.labelMode === "hover").length
  };
}
