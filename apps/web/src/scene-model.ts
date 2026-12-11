import {
  DEFAULT_WALL_HEIGHT_M,
  DEFAULT_WALL_THICKNESS_M,
  FALLBACK_METERS_PER_PIXEL,
  buildLayoutWalls,
  pointInRoom,
  resolveOpenings,
  roomAreaSquareMeters,
  roomLabelPoint,
  roomOutline,
  type LayoutFurniture,
  type LayoutFurnitureKind,
  type LayoutOpening,
  type LayoutPoint,
  type LayoutRoom,
  type LayoutRoomOverlap
} from "../../../packages/shared/src/index";
import { furnitureCatalogEntry, furnitureColor } from "./furniture-catalog";

/**
 * 渲染无关的 3D 场景模型。
 *
 * 这里只描述「房子由什么组成」：去重墙图、墙板与洞口、地面轮廓、设备落点、
 * 剖切参数和主题配色；不涉及 SVG 轴测投影，也不引用 three.js。
 * SVG 回退视图与 WebGL 预览共用同一份几何，避免两种渲染出现偏差。
 */

export type SceneTheme = "light" | "dark";

export interface SceneDeviceInput {
  entityId: string;
  x: number;
  y: number;
}

export interface SceneLayoutInput {
  width: number;
  height: number;
  rooms: LayoutRoom[];
  devices: SceneDeviceInput[];
  openings?: LayoutOpening[] | null;
  furniture?: LayoutFurniture[] | null;
  wallHeightM?: number | null;
  wallThicknessM?: number | null;
  calibration?: { metersPerPixel: number } | null;
  scale?: number | null;
}

export interface ScenePoint {
  x: number;
  y: number;
}

/** 墙板矩形：沿墙方向的像素区间 + 高度区间。 */
export interface ScenePanel {
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

/** 已挂载到墙上的门窗洞口，坐标为沿墙像素区间与高度区间。 */
export interface SceneOpening {
  id: string;
  kind: "door" | "window";
  wallId: string;
  u0: number;
  u1: number;
  sill: number;
  head: number;
  hinge: "start" | "end";
  swing: "in" | "out";
}

export interface SceneWall {
  id: string;
  a: ScenePoint;
  b: ScenePoint;
  /** 单位法向量，指向第一个房间的外侧。 */
  normal: ScenePoint;
  length: number;
  kind: "exterior" | "shared";
  roomIds: string[];
  /** 完整墙高（画布像素）；实际可见高度由剖切决定。 */
  height: number;
  openings: SceneOpening[];
}

export interface SceneRoom {
  id: string;
  name: string;
  areaM2: number | null;
  label: ScenePoint;
  /** 地面轮廓顶点（画布坐标，首尾不重复）。 */
  outline: ScenePoint[];
}

export interface SceneDevice {
  entityId: string;
  x: number;
  y: number;
  /** 设备悬浮落点离地高度（画布像素）。 */
  height: number;
  depth: number;
}

export interface SceneUnattachedOpening {
  id: string;
  kind: "door" | "window";
  anchor: ScenePoint;
}

/** 用户摆放的家具：米制尺寸 + 画布中心点，3D 里挤出为圆角体块。 */
export interface SceneFurnitureItem {
  id: string;
  kind: LayoutFurnitureKind;
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  heightM: number;
  /** 顺时针角度（度）。 */
  rotationDeg: number;
  color: string;
  /** 家具中心所在的房间；没有落在房间里时为 null。 */
  roomId: string | null;
}

export interface SceneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * 娃娃屋剖切参数：
 * - 靠近相机的一侧外墙削到 curbHeight（约 0.14m），露出室内；
 * - 内墙统一限高 interiorHeight（约 1.25m），不遮挡视线；
 * - cameraDir 是平面内指向相机的单位向量，WebGL 轨道相机旋转时更新。
 */
export interface SceneCutaway {
  curbHeight: number;
  interiorHeight: number;
  cameraDir: ScenePoint;
}

/** 主题配色：SVG 走 CSS 变量，WebGL 需要具体色值，这里统一提供。 */
export interface ScenePalette {
  background: string;
  ground: string;
  floor: string;
  floorEdge: string;
  wallExterior: string;
  wallInterior: string;
  wallTop: string;
  wallCurb: string;
  door: string;
  glass: string;
  frame: string;
  device: string;
  deviceActive: string;
  label: string;
  muted: string;
}

export interface SceneModel {
  width: number;
  height: number;
  metersPerPixel: number | null;
  /** 画布像素 → 米的换算比例；未标定时使用名义比例。 */
  unitScale: number;
  wallHeight: number;
  wallThickness: number;
  deviceHeight: number;
  rooms: SceneRoom[];
  walls: SceneWall[];
  devices: SceneDevice[];
  furniture: SceneFurnitureItem[];
  unattached: SceneUnattachedOpening[];
  warnings: string[];
  overlaps: LayoutRoomOverlap[];
  bounds: SceneBounds;
  cutaway: SceneCutaway;
  theme: SceneTheme;
  palette: ScenePalette;
}

/**
 * 暗色主题按参考实现对齐：深夜蓝背景、深色底座、浅灰泥墙面配深色墙帽，
 * 玻璃偏冷光，设备高亮用薄荷绿，暖色只留给灯。
 */
const DARK_PALETTE: ScenePalette = {
  background: "#0a0e1a",
  ground: "#141927",
  floor: "#2a3345",
  floorEdge: "#3f5a7a",
  wallExterior: "#ddd6c7",
  wallInterior: "#cfc8b9",
  wallTop: "#262b3a",
  wallCurb: "#dcd6c9",
  door: "#b9793f",
  glass: "#8fc3ff",
  frame: "#e6eef7",
  device: "#f4c98d",
  deviceActive: "#8ef0cf",
  label: "#f2f6f1",
  muted: "#8b9b94"
};

/** 亮色主题是日照模型：暖米色底、浅木色与乳白墙面，墙帽压成暖灰。 */
const LIGHT_PALETTE: ScenePalette = {
  background: "#efe9db",
  ground: "#cabca2",
  floor: "#e6ddcc",
  floorEdge: "#c9bfa9",
  wallExterior: "#e3d5bd",
  wallInterior: "#d6c8b0",
  wallTop: "#a8977b",
  wallCurb: "#ddd0b8",
  door: "#a9641f",
  glass: "#2f6f9e",
  frame: "#fbf7ef",
  device: "#a9641f",
  deviceActive: "#1f8a6c",
  label: "#24302b",
  muted: "#6f7b72"
};

export function scenePalette(theme: SceneTheme): ScenePalette {
  return theme === "light" ? LIGHT_PALETTE : DARK_PALETTE;
}

/** SVG 轴测视图的默认相机方向：屏幕纵深为 x + y，视点在 (1, 1) 方向。 */
export function defaultCutawayCameraDir(): ScenePoint {
  return { x: Math.SQRT1_2, y: Math.SQRT1_2 };
}

export function normalizeDirection(point: ScenePoint): ScenePoint {
  const length = Math.hypot(point.x, point.y);
  return length > 1e-6 ? { x: point.x / length, y: point.y / length } : defaultCutawayCameraDir();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function metersPerPixel(layout: SceneLayoutInput): number | null {
  const value = layout.calibration?.metersPerPixel ?? layout.scale ?? null;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * 剖切高度按米制换算；未标定时按墙高比例推算，保证回退视图仍是娃娃屋观感。
 */
export function buildCutaway(
  wallHeight: number,
  mpp: number | null,
  cameraDir: ScenePoint = defaultCutawayCameraDir()
): SceneCutaway {
  const curbHeight = mpp
    ? clamp(0.14 / mpp, wallHeight * 0.03, wallHeight * 0.3)
    : wallHeight * 0.06;
  const interiorHeight = mpp
    ? clamp(1.25 / mpp, wallHeight * 0.2, wallHeight * 0.8)
    : wallHeight * 0.46;
  return { curbHeight, interiorHeight, cameraDir: normalizeDirection(cameraDir) };
}

/** 同一条墙线上首尾相接的一段墙链；剖切高度必须整链一致，否则会留下断头墙片。 */
export interface WallChain {
  walls: SceneWall[];
  /** 链中点（画布坐标），用于判断墙链落在剖切面的哪一侧。 */
  midpoint: ScenePoint;
}

function chainMidpoint(ux: number, uy: number, offset: number, t0: number, t1: number): ScenePoint {
  const mid = (t0 + t1) / 2;
  // 直线上的垂足 plus 链中点：n = (-uy, ux)，垂足 = offset * n。
  return { x: -uy * offset + ux * mid, y: ux * offset + uy * mid };
}

/**
 * 把共线且首尾相接的墙合并成墙链。
 *
 * 房间边界被交叉点切成很多原子墙段，如果逐段判断剖切高度，同一条墙上会出现
 * 半截整高、半截矮墙的落差，在 3D 里就是悬空的断头墙片，所以这里先归链。
 */
export function wallChains(walls: readonly SceneWall[]): WallChain[] {
  const groups = new Map<string, {
    ux: number;
    uy: number;
    offset: number;
    entries: Array<{ wall: SceneWall; t0: number; t1: number }>;
  }>();
  for (const wall of walls) {
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    if (length <= 1e-6) {
      continue;
    }
    let ux = (wall.b.x - wall.a.x) / length;
    let uy = (wall.b.y - wall.a.y) / length;
    // 方向统一到同一侧，反向书写的墙段才能落到同一条直线上。
    if (ux < -1e-3 || (Math.abs(ux) <= 1e-3 && uy < 0)) {
      ux = -ux;
      uy = -uy;
    }
    const offset = ux * wall.a.y - uy * wall.a.x;
    const key = `${Math.round(ux * 200)},${Math.round(uy * 200)},${Math.round(offset * 2)}`;
    let group = groups.get(key);
    if (!group) {
      group = { ux, uy, offset, entries: [] };
      groups.set(key, group);
    }
    const t0 = ux * wall.a.x + uy * wall.a.y;
    const t1 = ux * wall.b.x + uy * wall.b.y;
    group.entries.push({ wall, t0: Math.min(t0, t1), t1: Math.max(t0, t1) });
  }

  const chains: WallChain[] = [];
  for (const group of groups.values()) {
    group.entries.sort((left, right) => left.t0 - right.t0);
    let walls: SceneWall[] = [];
    let start = 0;
    let end = Number.NEGATIVE_INFINITY;
    for (const entry of group.entries) {
      if (walls.length > 0 && entry.t0 - end <= 1) {
        walls.push(entry.wall);
        end = Math.max(end, entry.t1);
      } else {
        if (walls.length > 0) {
          chains.push({ walls, midpoint: chainMidpoint(group.ux, group.uy, group.offset, start, end) });
        }
        walls = [entry.wall];
        start = entry.t0;
        end = entry.t1;
      }
    }
    if (walls.length > 0) {
      chains.push({ walls, midpoint: chainMidpoint(group.ux, group.uy, group.offset, start, end) });
    }
  }
  return chains;
}

/**
 * 剖切后的墙体可见高度。
 *
 * 剖切面是过户型中心、垂直于相机方向的平面。墙链按中心在剖切面上的位置
 * 得到 0..1 的「远近度」：近侧统一削到 curbHeight，远侧外墙保持整高、
 * 内墙限高到 interiorHeight，中间用一段平滑过渡，避免整高墙和矮墙直接
 * 贴在一起留下悬空断头，也避免相机跨过临界角时墙体高度突跳。
 * 同一条墙线上的墙段永远是同一个高度，切口沿墙线闭合。
 */
export function wallVisibleHeights(
  walls: readonly SceneWall[],
  cutaway: SceneCutaway,
  bounds: SceneBounds
): Map<string, number> {
  const { x: dx, y: dy } = cutaway.cameraDir;
  const project = (x: number, y: number): number => x * dx + y * dy;
  const corners = [
    project(bounds.minX, bounds.minY),
    project(bounds.minX, bounds.maxY),
    project(bounds.maxX, bounds.minY),
    project(bounds.maxX, bounds.maxY)
  ];
  const nearEdge = Math.min(...corners);
  const span = Math.max(1e-6, Math.max(...corners) - nearEdge);

  const heights = new Map<string, number>();
  for (const chain of wallChains(walls)) {
    // distance：0 为离相机最远，1 为最近。
    const distance = (project(chain.midpoint.x, chain.midpoint.y) - nearEdge) / span;
    // 近侧（>60%）保持矮墙，远侧（<30%）到达限高，中间 30% 平滑过渡。
    const t = clamp((0.6 - distance) / 0.3, 0, 1);
    const blend = t * t * (3 - 2 * t);
    const shared = chain.walls.some((wall) => wall.kind === "shared");
    for (const wall of chain.walls) {
      const far = shared ? cutaway.interiorHeight : wall.height;
      const height = cutaway.curbHeight + (far - cutaway.curbHeight) * blend;
      heights.set(wall.id, Math.min(wall.height, height));
    }
  }
  return heights;
}

export interface WallEndExtension {
  start: boolean;
  end: boolean;
}

/**
 * 每段墙两端是否需要向外补半个墙厚。
 *
 * 只补「阳角」：同一端点上还接着另一段不共线的墙时，两段墙各补半厚，
 * 转角才是实心的；共线续接的端点不补，避免整高墙在矮墙上方留下凸出的墙耳。
 */
export function wallEndExtensions(walls: readonly SceneWall[]): Map<string, WallEndExtension> {
  const byPoint = new Map<string, SceneWall[]>();
  const keyOf = (point: ScenePoint): string => `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;
  for (const wall of walls) {
    for (const point of [wall.a, wall.b]) {
      const key = keyOf(point);
      const list = byPoint.get(key);
      if (list) {
        list.push(wall);
      } else {
        byPoint.set(key, [wall]);
      }
    }
  }

  const result = new Map<string, WallEndExtension>();
  for (const wall of walls) {
    const dx = wall.b.x - wall.a.x;
    const dy = wall.b.y - wall.a.y;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const corner = (point: ScenePoint): boolean => {
      const others = byPoint.get(keyOf(point)) ?? [];
      return others.some((other) => {
        if (other.id === wall.id) {
          return false;
        }
        const ox = other.b.x - other.a.x;
        const oy = other.b.y - other.a.y;
        const otherLength = Math.hypot(ox, oy) || 1;
        return Math.abs(ux * (oy / otherLength) - uy * (ox / otherLength)) > 0.05;
      });
    };
    result.set(wall.id, { start: corner(wall.a), end: corner(wall.b) });
  }
  return result;
}

/** 墙体局部坐标 → 画布坐标：u 沿墙起点方向，offset 沿法向量。 */
export function wallPointAt(
  wall: Pick<SceneWall, "a" | "b" | "normal" | "length">,
  u: number,
  offset = 0
): ScenePoint {
  const length = wall.length || 1;
  const dx = (wall.b.x - wall.a.x) / length;
  const dy = (wall.b.y - wall.a.y) / length;
  return {
    x: wall.a.x + dx * u + wall.normal.x * offset,
    y: wall.a.y + dy * u + wall.normal.y * offset
  };
}

/**
 * 把墙按洞口切成墙板：洞口左右保留整高，洞口上方保留过梁、下方保留窗台。
 * 高度按传入的可见墙高裁剪，剖切后的矮墙不会留下悬空的过梁。
 */
export function wallPanelsFor(
  wall: Pick<SceneWall, "length" | "openings">,
  height: number
): ScenePanel[] {
  const sorted = wall.openings
    .map((opening) => {
      const sill = clamp(opening.sill, 0, height);
      const head = clamp(opening.head, sill + 6, height);
      return {
        u0: clamp(opening.u0, 0, wall.length),
        u1: clamp(opening.u1, 0, wall.length),
        sill,
        head
      };
    })
    .filter((opening) => opening.u1 - opening.u0 > 1)
    .sort((left, right) => left.u0 - right.u0);

  const panels: ScenePanel[] = [];
  let cursor = 0;
  for (const opening of sorted) {
    const u0 = Math.max(opening.u0, cursor);
    if (u0 > cursor + 0.5) {
      panels.push({ u0: cursor, u1: u0, z0: 0, z1: height });
    }
    if (opening.sill > 0.5) {
      panels.push({ u0, u1: opening.u1, z0: 0, z1: opening.sill });
    }
    if (height - opening.head > 0.5) {
      panels.push({ u0, u1: opening.u1, z0: opening.head, z1: height });
    }
    cursor = Math.max(cursor, opening.u1);
  }
  if (wall.length - cursor > 0.5) {
    panels.push({ u0: cursor, u1: wall.length, z0: 0, z1: height });
  }
  return panels;
}

export interface SceneModelOptions {
  theme?: SceneTheme;
  /** 剖切判断使用的相机方向；SVG 固定为轴测方向，WebGL 随轨道相机更新。 */
  cameraDir?: ScenePoint;
}

export function buildSceneModel(layout: SceneLayoutInput, options: SceneModelOptions = {}): SceneModel {
  const theme: SceneTheme = options.theme === "light" ? "light" : "dark";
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
  const openingsByWall = new Map<string, SceneOpening[]>();
  for (const opening of resolved) {
    const half = opening.width / 2;
    const center = clamp(opening.distance, half, Math.max(half, opening.wall.length - half));
    const sill = clamp(opening.sill, 0, wallHeight);
    const head = clamp(opening.sill + opening.height, sill + 6, wallHeight);
    const entry: SceneOpening = {
      id: opening.opening.id,
      kind: opening.opening.kind,
      wallId: opening.wall.id,
      u0: clamp(center - half, 0, opening.wall.length),
      u1: clamp(center + half, 0, opening.wall.length),
      sill,
      head,
      hinge: opening.opening.hinge === "end" ? "end" : "start",
      swing: opening.opening.swing === "out" ? "out" : "in"
    };
    const list = openingsByWall.get(opening.wall.id);
    if (list) {
      list.push(entry);
    } else {
      openingsByWall.set(opening.wall.id, [entry]);
    }
  }

  const bounds: SceneBounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY
  };
  const track = (point: LayoutPoint): void => {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  };

  const rooms: SceneRoom[] = layout.rooms.map((room) => {
    const outline = roomOutline(room).map((point) => ({ x: point.x, y: point.y }));
    for (const point of outline) {
      track(point);
    }
    const label = roomLabelPoint(room);
    return {
      id: room.id,
      name: room.name,
      areaM2: roomAreaSquareMeters(room, mpp),
      label: { x: label.x, y: label.y },
      outline
    };
  });

  const walls: SceneWall[] = graph.walls.map((wall) => ({
    id: wall.id,
    a: { x: wall.a.x, y: wall.a.y },
    b: { x: wall.b.x, y: wall.b.y },
    normal: { x: wall.normal.x, y: wall.normal.y },
    length: wall.length,
    kind: wall.kind,
    roomIds: [...wall.roomIds],
    height: wallHeight,
    openings: openingsByWall.get(wall.id) ?? []
  }));
  for (const wall of walls) {
    track(wall.a);
    track(wall.b);
  }

  const ordered = [...layout.devices].sort((left, right) => (left.x + left.y) - (right.x + right.y));
  const devices: SceneDevice[] = ordered.map((device) => {
    track({ x: device.x, y: device.y });
    return {
      entityId: device.entityId,
      x: device.x,
      y: device.y,
      height: deviceHeight,
      depth: device.x + device.y
    };
  });

  const unattachedOpenings: SceneUnattachedOpening[] = unattached.map((opening) => ({
    id: opening.id,
    kind: opening.kind,
    anchor: { x: opening.anchor.x, y: opening.anchor.y }
  }));
  for (const opening of unattachedOpenings) {
    track(opening.anchor);
  }

  const furniture: SceneFurnitureItem[] = (Array.isArray(layout.furniture) ? layout.furniture : [])
    .filter((item) => Number.isFinite(item.x) && Number.isFinite(item.y))
    .map((item) => {
      const entry = furnitureCatalogEntry(item.kind);
      const host = layout.rooms.find((room) => pointInRoom({ x: item.x, y: item.y }, room)) ?? null;
      return {
        id: item.id,
        kind: item.kind,
        x: item.x,
        y: item.y,
        widthM: item.widthM,
        depthM: item.depthM,
        heightM: entry.heightM,
        rotationDeg: item.rotation,
        color: furnitureColor(item),
        roomId: host?.id ?? null
      };
    });

  if (!Number.isFinite(bounds.minX) || !Number.isFinite(bounds.minY)) {
    bounds.minX = 0;
    bounds.minY = 0;
    bounds.maxX = width;
    bounds.maxY = height;
  }
  bounds.maxX = Math.max(bounds.maxX, bounds.minX + 1);
  bounds.maxY = Math.max(bounds.maxY, bounds.minY + 1);

  const warnings = [...graph.warnings];
  if (unattached.length > 0) {
    warnings.push(`有 ${unattached.length} 个门窗未附着到墙体，请在 2D 中拖动到墙边重新挂载`);
  }

  return {
    width,
    height,
    metersPerPixel: mpp,
    unitScale: mpp ?? FALLBACK_METERS_PER_PIXEL,
    wallHeight,
    wallThickness,
    deviceHeight,
    rooms,
    walls,
    devices,
    furniture,
    unattached: unattachedOpenings,
    warnings,
    overlaps: graph.overlaps,
    bounds,
    cutaway: buildCutaway(wallHeight, mpp, options.cameraDir ?? defaultCutawayCameraDir()),
    theme,
    palette: scenePalette(theme)
  };
}
