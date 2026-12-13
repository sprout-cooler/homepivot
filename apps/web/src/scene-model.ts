import {
  DEFAULT_WALL_HEIGHT_M,
  DEFAULT_WALL_THICKNESS_M,
  FALLBACK_METERS_PER_PIXEL,
  findRoomOverlaps,
  layoutWallsFor,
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
  type LayoutRoomOverlap,
  type LayoutWallEdge,
  type LayoutWallNode
} from "../../../packages/shared/src/index";
import { wallThicknessFor } from "./plan-render";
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
  /** 持久化墙图：墙段、节点与每段墙厚，是 3D 墙体的唯一几何来源。 */
  wallNodes?: LayoutWallNode[] | null;
  walls?: LayoutWallEdge[] | null;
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

/** 墙板区间：沿墙方向的像素区间 + 底高 + 两端顶面高度。 */
export interface ScenePanel {
  u0: number;
  u1: number;
  z0: number;
  /** 顶面在 u0 处的高度。 */
  z1: number;
  /** 顶面在 u1 处的高度；缺省与 z1 相同（平顶）。 */
  z1End?: number;
}

/** 一段墙的顶面高度：沿墙线从 start 线性过渡到 end。 */
export interface WallTop {
  start: number;
  end: number;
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
  /** 该墙的可见墙厚（画布像素）：外墙与共享墙一致，避免共享墙发虚变细。 */
  thickness: number;
  /** 完整墙高（画布像素）；实际可见高度由剖切决定。 */
  height: number;
  /** 剖切后的顶面高度，沿墙线线性过渡。 */
  top: WallTop;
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
 * 娃娃屋剖切参数（可选视图）：
 * - enabled 为 false 时按真实墙高完整渲染，任何方位角下都不削墙；
 * - 开启后靠近相机的一侧外墙削到 curbHeight（约 0.14m），露出室内；
 * - 内墙统一限高 interiorHeight（约 1.25m），不遮挡视线；
 * - cameraDir 是平面内指向相机的单位向量，WebGL 轨道相机旋转时更新。
 */
export interface SceneCutaway {
  enabled: boolean;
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
  cameraDir: ScenePoint = defaultCutawayCameraDir(),
  enabled = false
): SceneCutaway {
  const curbHeight = mpp
    ? clamp(0.14 / mpp, wallHeight * 0.03, wallHeight * 0.3)
    : wallHeight * 0.06;
  const interiorHeight = mpp
    ? clamp(1.25 / mpp, wallHeight * 0.2, wallHeight * 0.8)
    : wallHeight * 0.46;
  return { enabled, curbHeight, interiorHeight, cameraDir: normalizeDirection(cameraDir) };
}

function wallNodeKey(point: ScenePoint): string {
  return `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;
}

/**
 * 每个墙角节点在剖切方向上的「远近度」：0 为离相机最近，1 为最远。
 *
 * 剖切面是过户型中心、垂直于相机方向的平面；远近度只由节点位置决定，是随
 * 方位角连续变化的平滑量。
 */
function wallNodeDepths(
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

  const depths = new Map<string, number>();
  for (const wall of walls) {
    for (const point of [wall.a, wall.b]) {
      const key = wallNodeKey(point);
      if (depths.has(key)) {
        continue;
      }
      // distance：0 为离相机最远，1 为最近；近侧（>60%）削到矮墙，
      // 远侧（<30%）保留限高，中间 30% 平滑过渡。
      const distance = (project(point.x, point.y) - nearEdge) / span;
      const t = clamp((0.6 - distance) / 0.3, 0, 1);
      depths.set(key, t * t * (3 - 2 * t));
    }
  }
  return depths;
}

/**
 * 墙体朝向相机的程度：1 为正面朝向相机（需要被削掉），0 为侧向或背向（保留整高）。
 *
 * 娃娃屋剖切只削「挡在相机和室内之间」的那面墙；侧墙如果也按位置削，就会在
 * 某些方位角整段塌成矮墙，看起来像墙凭空消失。这里用墙面法向与相机方向的
 * 夹角做连续过渡，既不会整段突跳，也不会削掉不该削的墙。
 */
function wallFrontness(wall: Pick<SceneWall, "normal" | "kind">, cutaway: SceneCutaway): number {
  if (wall.kind === "shared") {
    // 内墙两侧都是室内，法向没有「朝外」的含义，只按位置远近削。
    return 1;
  }
  const facing = wall.normal.x * cutaway.cameraDir.x + wall.normal.y * cutaway.cameraDir.y;
  return clamp((facing - 0.2) / 0.45, 0, 1);
}

/**
 * 每段墙的顶面高度（起点/终点分别取所在节点的高度）。
 *
 * 剖切关闭时所有墙都取真实墙高，方位角怎么转都不变；开启后
 * 顶高 = 该墙限高 - 需要削掉的量 × 朝向程度；内墙再按 interiorHeight 封顶。
 * 同一墙线上的墙段共用节点远近度与法向，因此整条墙线高度连续、没有台阶。
 */
export function wallTopHeights(
  walls: readonly SceneWall[],
  cutaway: SceneCutaway,
  bounds: SceneBounds
): Map<string, WallTop> {
  const tops = new Map<string, WallTop>();
  if (!cutaway.enabled) {
    for (const wall of walls) {
      tops.set(wall.id, { start: wall.height, end: wall.height });
    }
    return tops;
  }
  const depths = wallNodeDepths(walls, cutaway, bounds);
  for (const wall of walls) {
    const limit = wall.kind === "shared" ? Math.min(wall.height, cutaway.interiorHeight) : wall.height;
    const frontness = wallFrontness(wall, cutaway);
    const heightAt = (point: ScenePoint): number => {
      const depth = depths.get(wallNodeKey(point)) ?? 1;
      const target = cutaway.curbHeight + (limit - cutaway.curbHeight) * depth;
      return limit - (limit - target) * frontness;
    };
    tops.set(wall.id, { start: heightAt(wall.a), end: heightAt(wall.b) });
  }
  return tops;
}

/** 墙顶在沿墙位置 u 处的高度；u 超出墙长时按端点高度夹取。 */
export function wallTopAt(
  top: number | WallTop,
  wall: Pick<SceneWall, "length">,
  u: number
): number {
  if (typeof top === "number") {
    return top;
  }
  const length = wall.length > 1e-6 ? wall.length : 0;
  const t = length > 0 ? clamp(u / length, 0, 1) : 0;
  return top.start + (top.end - top.start) * t;
}

/** 墙端向外补的长度（画布像素）；0 表示不补。 */
export interface WallEndExtension {
  start: number;
  end: number;
}

/**
 * 每段墙两端需要向外补的长度。
 *
 * 端点是「阳角」或「T 接」时补到邻墙的远侧面（邻墙半厚），转角与 T 接因此
 * 闭合且不出现凸出的墙耳；共线续接的端点不补（墙体本来就连着），悬空端点
 * 也不补，避免在墙头多出一截。
 */
export function wallEndExtensions(walls: readonly SceneWall[]): Map<string, WallEndExtension> {
  const byPoint = new Map<string, SceneWall[]>();
  for (const wall of walls) {
    for (const point of [wall.a, wall.b]) {
      const key = wallNodeKey(point);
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
    const extensionAt = (point: ScenePoint): number => {
      const others = (byPoint.get(wallNodeKey(point)) ?? []).filter((other) => other.id !== wall.id);
      let collinear = false;
      let reach = 0;
      for (const other of others) {
        const ox = other.b.x - other.a.x;
        const oy = other.b.y - other.a.y;
        const otherLength = Math.hypot(ox, oy) || 1;
        if (Math.abs(ux * (oy / otherLength) - uy * (ox / otherLength)) <= 0.05) {
          collinear = true;
          continue;
        }
        reach = Math.max(reach, other.thickness / 2);
      }
      return collinear ? 0 : reach;
    };
    result.set(wall.id, { start: extensionAt(wall.a), end: extensionAt(wall.b) });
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
 * 顶面高度沿墙线插值（top 可以是单值，也可以是两端不同的斜切），过梁与窗台
 * 都按洞口两端的实际墙顶裁剪，剖切后的矮墙不会留下悬空的过梁。
 */
export function wallPanelsFor(
  wall: Pick<SceneWall, "length" | "openings">,
  top: number | WallTop
): ScenePanel[] {
  const topAt = (u: number): number => wallTopAt(top, wall, u);
  const sorted = wall.openings
    .map((opening) => {
      const u0 = clamp(Math.min(opening.u0, opening.u1), 0, wall.length);
      const u1 = clamp(Math.max(opening.u0, opening.u1), 0, wall.length);
      // 洞口按两端较低的一侧裁剪，斜切墙上也不会露出高过墙顶的门窗。
      const localTop = Math.min(topAt(u0), topAt(u1));
      const sill = clamp(opening.sill, 0, localTop);
      const head = clamp(opening.head, sill, Math.max(sill, localTop));
      return { u0, u1, sill, head };
    })
    .filter((opening) => opening.u1 - opening.u0 > 1)
    .sort((left, right) => left.u0 - right.u0);

  const panels: ScenePanel[] = [];
  const push = (u0: number, u1: number, z0: number): void => {
    if (u1 - u0 <= 0.5) {
      return;
    }
    const z1 = topAt(u0);
    const z1End = topAt(u1);
    if (Math.max(z1, z1End) - z0 <= 0.5) {
      return;
    }
    panels.push({ u0, u1, z0, z1, z1End });
  };

  let cursor = 0;
  for (const opening of sorted) {
    const u0 = Math.max(opening.u0, cursor);
    if (u0 > cursor + 0.5) {
      push(cursor, u0, 0);
    }
    if (opening.sill > 0.5) {
      panels.push({ u0, u1: opening.u1, z0: 0, z1: opening.sill, z1End: opening.sill });
    }
    push(u0, opening.u1, opening.head);
    cursor = Math.max(cursor, opening.u1);
  }
  push(cursor, wall.length, 0);
  return panels;
}

export interface SceneModelOptions {
  theme?: SceneTheme;
  /** 剖切判断使用的相机方向；SVG 固定为轴测方向，WebGL 随轨道相机更新。 */
  cameraDir?: ScenePoint;
  /** 是否启用动态剖切；默认关闭，按真实墙高墙厚完整渲染。 */
  cutaway?: boolean;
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

  const graph = layoutWallsFor(layout);
  const overlaps = findRoomOverlaps(layout.rooms);
  const { resolved, unattached } = resolveOpenings(layout.openings, graph, mpp);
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

  const walls: SceneWall[] = graph.map((wall) => {
    // 墙厚按墙段自己的 thicknessM 换算，共享墙与外墙同厚。
    const ownThicknessM = Number.isFinite(wall.thicknessM) && (wall.thicknessM as number) > 0
      ? (wall.thicknessM as number)
      : wallThicknessM;
    const exteriorPx = mpp ? clamp(ownThicknessM / mpp, 3, 24) : Math.max(4, shortSide * 0.008);
    return {
      id: wall.id,
      a: { x: wall.a.x, y: wall.a.y },
      b: { x: wall.b.x, y: wall.b.y },
      normal: { x: wall.normal.x, y: wall.normal.y },
      length: wall.length,
      kind: wall.kind,
      roomIds: [...wall.roomIds],
      thickness: wallThicknessFor(wall.kind, exteriorPx),
      height: wallHeight,
      top: { start: wallHeight, end: wallHeight },
      openings: openingsByWall.get(wall.id) ?? []
    };
  });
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

  const warnings = overlaps.map((overlap) => (
    `房间「${overlap.names[0]}」与「${overlap.names[1]}」重叠：重叠区域不生成墙体，请调整房间边界`
  ));
  if (unattached.length > 0) {
    warnings.push(`有 ${unattached.length} 个门窗未附着到墙体，请在 2D 中拖动到墙边重新挂载`);
  }

  // 剖切高度依赖最终包围盒，所以放在最后统一算：墙顶沿墙线线性过渡。
  const cutaway = buildCutaway(
    wallHeight,
    mpp,
    options.cameraDir ?? defaultCutawayCameraDir(),
    options.cutaway === true
  );
  const tops = wallTopHeights(walls, cutaway, bounds);
  for (const wall of walls) {
    wall.top = tops.get(wall.id) ?? { start: wall.height, end: wall.height };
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
    overlaps,
    bounds,
    cutaway,
    theme,
    palette: scenePalette(theme)
  };
}
