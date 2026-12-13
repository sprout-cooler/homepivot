import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { apiUrl } from "../runtime";
import { Icon, PageHeader } from "../components/ui";
import { Plan3D } from "../components/Plan3D";
import { useLive } from "../live-context";
import { filterBySource, groupBySource, listSources, sourceLabel } from "../entity-sources";
import {
  classifyRoomOverlaps,
  createLayoutCalibration,
  isSimplePolygon,
  LAYOUT_FEATURE_FURNITURE,
  LAYOUT_FEATURE_OPENINGS,
  LAYOUT_FEATURE_WALLS,
  LAYOUT_FORMAT_WALLS,
  layoutWallsFor,
  migrateLayoutToWallGraph,
  nearestLayoutWall,
  planWallNodeMerge,
  pointOnWall,
  resolveOpenings,
  roomAreaSquareMeters,
  roomBounds,
  roomLabelPoint,
  roomOutline,
  roomWallNodeIds,
  sortRoomAreas,
  summarizeRoomAreas,
  syncRoomsWithWalls,
  translateWallNodes,
  unionRectanglesToPolygon,
  unionRoomsToPolygon,
  type Entity,
  type LayoutCalibration,
  type LayoutDevice,
  type LayoutFurniture,
  type LayoutFurnitureKind,
  type LayoutOpening,
  type LayoutPoint,
  type LayoutRoom,
  type LayoutWall,
  type LayoutWallEdge,
  type LayoutWallGraphState,
  type LayoutWallNode
} from "../../../../packages/shared/src/index";
import {
  deletePolygonVertex,
  insertPolygonVertex,
  MIN_POLYGON_EDGE,
  MIN_ROOM_SIZE,
  movePolygonVertex,
  moveRoom,
  resizeRoom,
  type ResizeHandle,
  type RoomRect,
  type VertexEditOptions
} from "../room-editor";
import { detectEnclosedRegionGroups, mapPixelRegionToCanvas, rgbaToWallMask } from "../floorplan-detect";
import {
  doorGeometry,
  floorKindForRoom,
  gridPlan,
  roomDimensionLabel,
  scaleBarPlan,
  solidSpans,
  wallPoint,
  wallQuad,
  wallThicknessFor,
  windowGeometry
} from "../plan-render";
import {
  createLayoutFurniture,
  FURNITURE_CATALOG,
  furnitureCatalogEntry,
  furnitureColor,
  furnitureGlyph,
  furnitureLabel,
  furniturePixels
} from "../furniture-catalog";
import {
  DEVICE_MODEL_SPECS,
  deviceModelForDomain,
  deviceModelSpec,
  isDeviceModelId
} from "../device-models";
import {
  collectSnapCandidates,
  dragReadout,
  snapPoint,
  wallDimensionChain
} from "../plan-snap";
import {
  canRedo,
  canUndo,
  createHistory,
  recordSnapshot,
  redoSnapshot,
  undoSnapshot,
  type LayoutHistory
} from "../layout-history";
import { Plan3DPreview } from "../components/Plan3DPreview";
import { findInsertTarget, INSERT_MAX_DISTANCE } from "../room-insert";
import {
  applyMarqueeSelection,
  canStartMarquee,
  imageDragEnabled,
  isMarqueeDrag,
  marqueeBoxFromPoints,
  marqueeVertexHits
} from "../marquee-select";
import {
  checkDraftRoom,
  closeDraftPoints,
  DRAFT_CLOSE_RADIUS,
  draftRoomShape,
  snapDraftPoint,
  type DraftCheck
} from "../room-draw";

interface DevicePoint { entityId: string; x: number; y: number; model?: LayoutDevice["model"] }
interface Layout {
  id: string;
  name: string;
  image: string | null;
  imageOpacity: number;
  imageX: number;
  imageY: number;
  imageScale: number;
  /** 底图锁定：不可拖动、缩放，也不参与指针命中。 */
  imageLocked?: boolean;
  width: number;
  height: number;
  scale: number | null;
  calibration: LayoutCalibration | null;
  rooms: LayoutRoom[];
  devices: DevicePoint[];
  wallNodes?: LayoutWallNode[];
  walls?: LayoutWallEdge[];
  openings?: LayoutOpening[];
  furniture?: LayoutFurniture[];
  wallHeightM?: number;
  wallThicknessM?: number;
  layoutFormat?: number;
  features?: string[];
  updatedAt: string;
}

type DragState =
  | { kind: "device"; entityId: string }
  | { kind: "opening-move"; openingId: string; wallId: string }
  | { kind: "furniture-move"; furnitureId: string; startX: number; startY: number; originX: number; originY: number }
  | { kind: "image"; startX: number; startY: number; originX: number; originY: number }
  | {
    kind: "room-move";
    roomId: string;
    startX: number;
    startY: number;
    origin: RoomRect;
    originPoints: LayoutPoint[] | null;
    /** 拖动开始时复制的墙图，避免每次移动叠加误差。 */
    originGraph: LayoutWallGraphState | null;
    nodeIds: string[];
  }
  | {
    kind: "room-resize";
    roomId: string;
    handle: ResizeHandle;
    startX: number;
    startY: number;
    origin: RoomRect;
    originGraph: LayoutWallGraphState | null;
    nodeIds: string[];
  }
  | {
    kind: "vertex-move";
    roomId: string;
    vertexIndex: number;
    startX: number;
    startY: number;
    originPoints: LayoutPoint[];
    originGraph: LayoutWallGraphState | null;
    nodeId: string | null;
  };

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function withDefaults(layout: Layout): Layout {
  const base: Layout = {
    ...layout,
    image: layout.image ?? null,
    imageOpacity: Number.isFinite(layout.imageOpacity) ? layout.imageOpacity : 0.85,
    imageX: Number.isFinite(layout.imageX) ? layout.imageX : 0,
    imageY: Number.isFinite(layout.imageY) ? layout.imageY : 0,
    imageScale: Number.isFinite(layout.imageScale) ? layout.imageScale : 1,
    imageLocked: layout.imageLocked === true,
    calibration: layout.calibration ?? null,
    wallNodes: Array.isArray(layout.wallNodes) ? layout.wallNodes : [],
    walls: Array.isArray(layout.walls) ? layout.walls : [],
    openings: Array.isArray(layout.openings) ? layout.openings : [],
    furniture: Array.isArray(layout.furniture) ? layout.furniture : [],
    wallHeightM: Number.isFinite(layout.wallHeightM) ? layout.wallHeightM : 2.7,
    wallThicknessM: Number.isFinite(layout.wallThicknessM) ? layout.wallThicknessM : 0.12,
    layoutFormat: Number.isFinite(layout.layoutFormat) ? layout.layoutFormat : LAYOUT_FORMAT_WALLS,
    features: Array.isArray(layout.features) ? layout.features : [LAYOUT_FEATURE_OPENINGS, LAYOUT_FEATURE_FURNITURE, LAYOUT_FEATURE_WALLS]
  };
  // 旧布局只有房间轮廓：载入时按端点量化 + 共线合并转成共享墙图，用户无需重画。
  if ((base.walls ?? []).length === 0 && base.rooms.length > 0) {
    const migrated = migrateLayoutToWallGraph(base.rooms);
    return { ...base, wallNodes: migrated.graph.nodes, walls: migrated.graph.walls, rooms: migrated.rooms };
  }
  return base;
}

/** 当前墙图；旧房间（没有 wallIds）由 layoutWallsFor 用派生墙补齐。 */
function layoutGraph(layout: Layout): LayoutWallGraphState {
  return {
    nodes: Array.isArray(layout.wallNodes) ? layout.wallNodes : [],
    walls: Array.isArray(layout.walls) ? layout.walls : []
  };
}

/** 写入新墙图并按墙图重算房间轮廓：共享墙一起变形，邻接房间边界自动跟随。 */
function applyWallGraph(layout: Layout, graph: LayoutWallGraphState): Layout {
  return {
    ...layout,
    wallNodes: graph.nodes,
    walls: graph.walls,
    rooms: syncRoomsWithWalls(layout.rooms, graph)
  };
}

/** 结构变化（增删房间、顶点增删）后重建墙图，重新去重共享墙。 */
function rebuildWallGraph(layout: Layout): Layout {
  const migrated = migrateLayoutToWallGraph(layout.rooms);
  return { ...layout, wallNodes: migrated.graph.nodes, walls: migrated.graph.walls, rooms: migrated.rooms };
}

function snapshotGraph(graph: LayoutWallGraphState): LayoutWallGraphState {
  return {
    nodes: graph.nodes.map((node) => ({ ...node })),
    walls: graph.walls.map((wall) => ({ ...wall, roomIds: [...wall.roomIds] }))
  };
}

/** 拖动过程中的兜底校验：任何房间自交或退化都视为非法，保留上一帧。 */
function isLayoutGeometryValid(rooms: readonly LayoutRoom[]): boolean {
  return rooms.every((room) => {
    const outline = roomOutline(room);
    return outline.length < 3 || isSimplePolygon(outline);
  });
}

function metersPerPixel(layout: Layout): number | null {
  const value = layout.calibration?.metersPerPixel ?? layout.scale;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** 外墙画布厚度的一半，用于判定「贴合」而不是「真重叠」。 */
function wallHalfThicknessPx(layout: Layout): number {
  const mpp = metersPerPixel(layout);
  const thickness = mpp ? Math.max(3, (layout.wallThicknessM ?? 0.12) / mpp) : 10;
  return thickness / 2;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close()
      };
    } catch {
      // 某些浏览器对特定图片格式不支持 createImageBitmap，回退到 <img>。
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("底图解码失败"));
      element.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(url)
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function createRoomId(): string {
  return `room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function LayoutPage({ isAdmin }: { isAdmin: boolean }) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState("");
  const [deviceSource, setDeviceSource] = useState("all");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationPoints, setCalibrationPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [calibrationLength, setCalibrationLength] = useState("5");
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [selectedVertex, setSelectedVertex] = useState<{ roomId: string; index: number } | null>(null);
  /** 待合并的墙节点（Shift 多选，可跨房间）。 */
  const [mergeNodeIds, setMergeNodeIds] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [draftPoints, setDraftPoints] = useState<LayoutPoint[]>([]);
  const [draftCursor, setDraftCursor] = useState<LayoutPoint | null>(null);
  const [draftIssue, setDraftIssue] = useState<string | null>(null);
  /** 「加点」模式：点击最近墙边插入顶点。 */
  const [insertMode, setInsertMode] = useState(false);
  const [insertPreview, setInsertPreview] = useState<{
    roomId: string;
    edgeIndex: number;
    point: LayoutPoint;
    valid: boolean;
    message: string;
  } | null>(null);
  /** 拖框选点：start/current 为画布坐标，hits 为实时命中的墙节点。 */
  const [marquee, setMarquee] = useState<{
    start: LayoutPoint;
    current: LayoutPoint;
    additive: boolean;
    moved: boolean;
    hits: string[];
  } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [openingTool, setOpeningTool] = useState<"none" | "door" | "window">("none");
  const [selectedOpeningId, setSelectedOpeningId] = useState<string | null>(null);
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [showDimensions, setShowDimensions] = useState(false);
  const [snapHint, setSnapHint] = useState<string | null>(null);
  const [pointerAt, setPointerAt] = useState<LayoutPoint | null>(null);
  const [areaSort, setAreaSort] = useState<"area" | "name">("area");
  const dragRef = useRef<DragState | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const historyRef = useRef<LayoutHistory<Layout>>(createHistory<Layout>());
  const [historyVersion, setHistoryVersion] = useState(0);
  const { client } = useLive();
  // 设备选择器按来源分组；来源筛选只影响下拉选项，不改变已保存的设备落点。
  const deviceSourceOptions = listSources(entities);
  const deviceGroups = groupBySource(filterBySource(entities, deviceSource));

  const load = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([api<Layout>("/layout"), api<Entity[]>("/entities")]);
      setLayout(withDefaults(l));
      setEntities(e);
      setSelected((current) => current || (e[0]?.id ?? ""));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, []);

  const reloadEntities = useCallback(async () => {
    try {
      setEntities(await api<Entity[]>("/entities"));
    } catch {
      // 实时通道重连后的补齐失败静默处理，下一次状态事件或手动刷新会再拉。
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "entity") {
        const incoming = event.entity as Entity | undefined;
        if (incoming) {
          setEntities((current) => current.map((item) => (item.id === incoming.id ? { ...item, ...incoming } : item)));
        }
        return;
      }
      if (event.type === "resync") {
        void reloadEntities();
      }
    });
  }, [client, reloadEntities]);

  async function runCommand(
    entityId: string,
    action: string,
    params: Record<string, unknown>
  ): Promise<{ status: string; detail: string }> {
    return api<{ status: string; detail: string }>("/commands", {
      method: "POST",
      body: JSON.stringify({ entityId, action, params })
    });
  }

  /** 在会改动几何数据的操作前记录一份布局快照。 */
  function recordHistory(): void {
    if (!layout || !isAdmin) {
      return;
    }
    historyRef.current = recordSnapshot(historyRef.current, layout);
    setHistoryVersion((value) => value + 1);
  }

  function undo() {
    if (!layout) {
      return;
    }
    const result = undoSnapshot(historyRef.current, layout);
    if (!result) {
      return;
    }
    historyRef.current = result.history;
    setLayout(withDefaults(result.snapshot));
    setSelectedVertex(null);
    setSelectedOpeningId(null);
    setSelectedFurnitureId(null);
    setSnapHint(null);
    setHistoryVersion((value) => value + 1);
    setMessage("已撤销上一步布局编辑");
  }

  function redo() {
    if (!layout) {
      return;
    }
    const result = redoSnapshot(historyRef.current, layout);
    if (!result) {
      return;
    }
    historyRef.current = result.history;
    setLayout(withDefaults(result.snapshot));
    setSelectedVertex(null);
    setSelectedOpeningId(null);
    setSelectedFurnitureId(null);
    setSnapHint(null);
    setHistoryVersion((value) => value + 1);
    setMessage("已重做布局编辑");
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (drawing) {
        if (event.key === "Escape") {
          event.preventDefault();
          cancelDrawing();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          finishDrawing();
          return;
        }
        if (event.key === "Backspace" || event.key === "Delete") {
          event.preventDefault();
          setDraftPoints((current) => current.slice(0, -1));
          return;
        }
      }
      if (insertMode && event.key === "Escape") {
        event.preventDefault();
        toggleInsertMode();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (event.key === "Escape") {
        setSelectedVertex(null);
        setSelectedOpeningId(null);
        setSelectedFurnitureId(null);
        setOpeningTool("none");
        setSnapHint(null);
        return;
      }
      if (event.key.toLowerCase() === "r" && selectedFurnitureId) {
        event.preventDefault();
        rotateSelectedFurniture(15);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedVertex) {
        event.preventDefault();
        deleteSelectedVertex();
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedOpeningId) {
        event.preventDefault();
        deleteSelectedOpening();
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedFurnitureId) {
        event.preventDefault();
        deleteSelectedFurniture();
      }
      if ((event.key === "Delete" || event.key === "Backspace")
        && viewMode === "2d"
        && layout?.devices.some((device) => device.entityId === selected)) {
        event.preventDefault();
        removeDevice(selected);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedVertex, selectedOpeningId, selectedFurnitureId, layout, isAdmin, selected, viewMode, entities, drawing, draftPoints, insertMode]);

  function pointFromEvent(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg || !layout) {
      return { x: 0, y: 0 };
    }
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * layout.width),
      y: Math.round(((event.clientY - rect.top) / rect.height) * layout.height)
    };
  }

  function onDevicePointerDown(event: React.PointerEvent<SVGGElement>, entityId: string) {
    if (calibrating) {
      return;
    }
    if (drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    setSelected(entityId);
    dragRef.current = { kind: "device", entityId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onImagePointerDown(event: React.PointerEvent<SVGImageElement>) {
    if (!layout || !imageDragEnabled({
      locked: layout.imageLocked === true,
      isAdmin,
      calibrating,
      drawing,
      insertMode
    })) {
      return;
    }
    event.stopPropagation();
    const point = pointFromEvent(event);
    dragRef.current = {
      kind: "image",
      startX: point.x,
      startY: point.y,
      originX: layout.imageX,
      originY: layout.imageY
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  /** 锁定 / 解锁底图；状态写入布局，保存后持久化。 */
  function toggleImageLock() {
    if (!layout || !isAdmin) {
      return;
    }
    const locked = layout.imageLocked === true;
    // 锁定前若正在拖底图，先结束拖动，避免锁定后仍被 pointermove 移动。
    dragRef.current = null;
    setLayout({ ...layout, imageLocked: !locked });
    setMessage(locked
      ? "底图已解锁，可拖动对齐、缩放与调透明度；记得保存布局"
      : "底图已锁定：不可拖动、不可缩放，也不参与点选；现在可在空白处拖框选点");
  }

  function onRoomPointerDown(event: React.PointerEvent<SVGGElement>, room: LayoutRoom) {
    if (!layout || !isAdmin || calibrating || drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    setSelectedOpeningId(null);
    if (additive) {
      setSelectedVertex(null);
      setSelectedRoomIds((current) => current.includes(room.id)
        ? current.filter((id) => id !== room.id)
        : [...current, room.id]);
      return;
    }
    setSelectedRoomIds([room.id]);
    setSelectedVertex(null);
    setMergeNodeIds([]);
    const point = pointFromEvent(event);
    recordHistory();
    const graph = layoutGraph(layout);
    dragRef.current = {
      kind: "room-move",
      roomId: room.id,
      startX: point.x,
      startY: point.y,
      origin: { x: room.x, y: room.y, width: room.width, height: room.height },
      originPoints: Array.isArray(room.points) && room.points.length > 0
        ? room.points.map((item) => ({ ...item }))
        : null,
      originGraph: snapshotGraph(graph),
      nodeIds: roomWallNodeIds(room, graph)
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onRoomHandlePointerDown(
    event: React.PointerEvent<SVGRectElement>,
    room: LayoutRoom,
    handle: ResizeHandle
  ) {
    if (!layout || !isAdmin || calibrating || drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    setSelectedRoomIds([room.id]);
    recordHistory();
    const point = pointFromEvent(event);
    const graph = layoutGraph(layout);
    dragRef.current = {
      kind: "room-resize",
      roomId: room.id,
      handle,
      startX: point.x,
      startY: point.y,
      origin: { x: room.x, y: room.y, width: room.width, height: room.height },
      originGraph: snapshotGraph(graph),
      nodeIds: roomWallNodeIds(room, graph)
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function vertexEditOptions(): VertexEditOptions | null {
    if (!layout) {
      return null;
    }
    return {
      bounds: { width: layout.width, height: layout.height },
      minEdgeLength: MIN_POLYGON_EDGE
    };
  }

  function applyRoomPoints(roomId: string, points: LayoutPoint[]): void {
    recordHistory();
    setLayout((prev) => {
      if (!prev) {
        return prev;
      }
      const rooms = prev.rooms.map((room) => room.id === roomId
        ? { ...room, ...roomBounds({ x: 0, y: 0, width: 0, height: 0, points }), points }
        : room);
      // 顶点增删改变了房间边，重新迁移墙图，保证共享墙仍然只有一份。
      return rebuildWallGraph({ ...prev, rooms });
    });
  }

  function onVertexPointerDown(
    event: React.PointerEvent<SVGCircleElement>,
    room: LayoutRoom,
    index: number
  ) {
    if (!layout || !isAdmin || calibrating || drawing || insertMode || !Array.isArray(room.points) || room.points.length < 3) {
      return;
    }
    event.stopPropagation();
    const graph = layoutGraph(layout);
    const nodeIds = roomWallNodeIds(room, graph);
    const nodeId = nodeIds[index] ?? null;
    if (event.shiftKey) {
      // Shift 多选墙节点（可跨房间）：选中的角点会被合并成同一个节点。
      setSelectedRoomIds([room.id]);
      setSelectedVertex(null);
      if (!nodeId) {
        setMessage("该顶点还没有挂到墙图，无法参与合并；请先保存或拖动房间让墙图生成");
        return;
      }
      setMergeNodeIds((current) => (current.includes(nodeId)
        ? current.filter((id) => id !== nodeId)
        : [...current, nodeId]));
      return;
    }
    setSelectedRoomIds([room.id]);
    setSelectedVertex({ roomId: room.id, index });
    setMergeNodeIds([]);
    recordHistory();
    const point = pointFromEvent(event);
    dragRef.current = {
      kind: "vertex-move",
      roomId: room.id,
      vertexIndex: index,
      startX: point.x,
      startY: point.y,
      originPoints: room.points.map((item) => ({ ...item })),
      originGraph: snapshotGraph(graph),
      nodeId
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  /** 进入 / 退出「加点」模式；双击只保留给画房间闭合，不再作为插点入口。 */
  function toggleInsertMode() {
    if (!isAdmin) {
      return;
    }
    if (insertMode) {
      setInsertMode(false);
      setInsertPreview(null);
      setSnapHint(null);
      setMessage("已退出加点模式");
      return;
    }
    setDrawing(false);
    setDraftPoints([]);
    setDraftCursor(null);
    setDraftIssue(null);
    setCalibrating(false);
    setCalibrationPoints([]);
    setOpeningTool("none");
    setInsertMode(true);
    setInsertPreview(null);
    setMessage("加点：把光标移到房间墙边线上，点击即可在最近的边插入顶点；Esc 退出");
  }

  /** 预览最近墙边上的插入位置；合法性沿用 insertPolygonVertex 的同一套校验。 */
  function updateInsertPreview(raw: LayoutPoint) {
    if (!layout) {
      return;
    }
    const target = findInsertTarget(raw, layout.rooms, INSERT_MAX_DISTANCE);
    if (!target) {
      setInsertPreview(null);
      setSnapHint(null);
      return;
    }
    const room = layout.rooms.find((item) => item.id === target.roomId);
    const options = vertexEditOptions();
    if (!room || !Array.isArray(room.points) || !options) {
      return;
    }
    const result = insertPolygonVertex(room.points, target.edgeIndex, target.point, options);
    const point = result.error ? target.point : result.points[result.index];
    setInsertPreview({
      roomId: target.roomId,
      edgeIndex: target.edgeIndex,
      point,
      valid: !result.error,
      message: result.error ?? "插入顶点"
    });
    setPointerAt(point);
    // 插入模式用画布上的标签提示，避免和吸附读数叠在一起。
    setSnapHint(null);
  }

  function handleInsertClick(raw: LayoutPoint) {
    if (!layout) {
      return;
    }
    const target = findInsertTarget(raw, layout.rooms, INSERT_MAX_DISTANCE);
    if (!target) {
      setMessage("请把光标移到房间墙边线附近再点击");
      return;
    }
    const room = layout.rooms.find((item) => item.id === target.roomId);
    if (!room || !Array.isArray(room.points) || room.points.length < 3) {
      return;
    }
    if (room.points.length >= 256) {
      setMessage("房间顶点已达上限，无法继续添加");
      return;
    }
    const options = vertexEditOptions();
    if (!options) {
      return;
    }
    const result = insertPolygonVertex(room.points, target.edgeIndex, target.point, options);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    // applyRoomPoints 已记录撤销快照，并重建墙图（新顶点会把墙段一分为二）。
    applyRoomPoints(room.id, result.points);
    setSelectedRoomIds([room.id]);
    setSelectedVertex({ roomId: room.id, index: result.index });
    setMergeNodeIds([]);
    setInsertMode(false);
    setInsertPreview(null);
    setSnapHint(null);
    setMessage("已插入顶点并选中，可直接拖动微调；再次点「加点」可继续插入");
  }

  function deleteSelectedVertex() {
    if (!layout || !isAdmin || !selectedVertex) {
      return;
    }
    const room = layout.rooms.find((item) => item.id === selectedVertex.roomId);
    if (!room || !Array.isArray(room.points) || room.points.length < 3) {
      setSelectedVertex(null);
      return;
    }
    const result = deletePolygonVertex(room.points, selectedVertex.index, {
      minEdgeLength: MIN_POLYGON_EDGE
    });
    if (result.error) {
      setMessage(result.error);
      return;
    }
    applyRoomPoints(room.id, result.points);
    setSelectedVertex(null);
    setMessage("已删除顶点；保存布局后服务端会再次校验多边形");
  }

  function deleteSelectedOpening() {
    if (!layout || !isAdmin || !selectedOpeningId) {
      return;
    }
    recordHistory();
    setLayout({ ...layout, openings: (layout.openings ?? []).filter((opening) => opening.id !== selectedOpeningId) });
    setSelectedOpeningId(null);
    setMessage("已删除门窗，保存布局后生效");
  }

  function updateFurniture(id: string, patch: Partial<Pick<LayoutFurniture, "widthM" | "depthM" | "rotation" | "color">>): void {
    setLayout((prev) => prev
      ? {
        ...prev,
        furniture: (prev.furniture ?? []).map((item) => item.id === id
          ? { ...item, ...patch, updatedAt: new Date().toISOString() }
          : item)
      }
      : prev);
  }

  function addFurnitureAt(kind: LayoutFurnitureKind, point: LayoutPoint): void {
    if (!layout || !isAdmin) {
      return;
    }
    recordHistory();
    const item = createLayoutFurniture(
      kind,
      Math.min(layout.width, Math.max(0, point.x)),
      Math.min(layout.height, Math.max(0, point.y))
    );
    setLayout((prev) => prev ? { ...prev, furniture: [...(prev.furniture ?? []), item] } : prev);
    setSelectedFurnitureId(item.id);
    setSelectedRoomIds([]);
    setSelectedVertex(null);
    setSelectedOpeningId(null);
    setMessage(`已添加${furnitureCatalogEntry(kind).label}：拖动移动，属性面板可改尺寸、朝向与颜色`);
  }

  function addFurnitureAtCenter(kind: LayoutFurnitureKind): void {
    if (!layout) {
      return;
    }
    const host = layout.rooms.find((room) => selectedRoomIds.includes(room.id));
    const point = host ? roomLabelPoint(host) : { x: layout.width / 2, y: layout.height / 2 };
    addFurnitureAt(kind, point);
  }

  function onPlanDrop(event: React.DragEvent<SVGSVGElement>): void {
    if (!isAdmin || calibrating) {
      return;
    }
    const kind = event.dataTransfer.getData("application/x-homepivot-furniture");
    const entry = FURNITURE_CATALOG.find((item) => item.kind === kind);
    if (!entry) {
      return;
    }
    event.preventDefault();
    addFurnitureAt(entry.kind, pointFromEvent(event));
  }

  function onFurniturePointerDown(event: React.PointerEvent<SVGGElement>, item: LayoutFurniture): void {
    if (!isAdmin || calibrating || drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    setSelectedFurnitureId(item.id);
    setSelectedRoomIds([]);
    setSelectedVertex(null);
    setSelectedOpeningId(null);
    recordHistory();
    const point = pointFromEvent(event);
    dragRef.current = {
      kind: "furniture-move",
      furnitureId: item.id,
      startX: point.x,
      startY: point.y,
      originX: item.x,
      originY: item.y
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function rotateSelectedFurniture(delta: number): void {
    if (!layout || !isAdmin || !selectedFurnitureId) {
      return;
    }
    const item = (layout.furniture ?? []).find((entry) => entry.id === selectedFurnitureId);
    if (!item) {
      return;
    }
    recordHistory();
    updateFurniture(item.id, { rotation: ((item.rotation + delta) % 360 + 360) % 360 });
    setMessage(`家具朝向 ${Math.round(((item.rotation + delta) % 360 + 360) % 360)}°`);
  }

  function deleteSelectedFurniture(): void {
    if (!layout || !isAdmin || !selectedFurnitureId) {
      return;
    }
    recordHistory();
    setLayout({
      ...layout,
      furniture: (layout.furniture ?? []).filter((item) => item.id !== selectedFurnitureId)
    });
    setSelectedFurnitureId(null);
    setMessage("已删除家具，保存布局后生效");
  }

  function updateRoom(id: string, patch: Partial<Pick<LayoutRoom, "name" | "width" | "height">>): void {
    setLayout((prev) => prev
      ? { ...prev, rooms: prev.rooms.map((room) => (room.id === id ? { ...room, ...patch } : room)) }
      : prev);
  }

  function updateOpening(id: string, patch: Partial<Pick<LayoutOpening, "widthM" | "heightM" | "sillM" | "hinge" | "swing" | "kind">>): void {
    setLayout((prev) => prev
      ? {
        ...prev,
        openings: (prev.openings ?? []).map((opening) => opening.id === id
          ? { ...opening, ...patch, updatedAt: new Date().toISOString() }
          : opening)
      }
      : prev);
  }

  function removeDevice(entityId: string): void {
    if (!layout || !isAdmin) {
      return;
    }
    const name = entities.find((entity) => entity.id === entityId)?.name ?? entityId;
    if (!window.confirm(`确定从布局中移除「${name}」的设备落点吗？保存布局后生效。`)) {
      return;
    }
    recordHistory();
    setLayout({ ...layout, devices: layout.devices.filter((device) => device.entityId !== entityId) });
    if (selected === entityId) {
      setSelected("");
    }
    setMessage(`已移除「${name}」的设备落点，保存布局后生效`);
  }

  function updateDevice(entityId: string, patch: Partial<{ x: number; y: number; model: LayoutDevice["model"] }>): void {
    setLayout((prev) => prev
      ? {
        ...prev,
        devices: prev.devices.map((device) => (device.entityId === entityId ? { ...device, ...patch } : device))
      }
      : prev);
  }

  function addOpeningAt(wall: LayoutWall, t: number): void {
    if (!layout || !isAdmin || openingTool === "none") {
      return;
    }
    const kind = openingTool;
    const clamped = Math.min(0.98, Math.max(0.02, t));
    const opening: LayoutOpening = {
      id: `opening-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      wallId: wall.id,
      anchor: pointOnWall(wall, clamped),
      t: clamped,
      widthM: kind === "door" ? 0.9 : 1.2,
      heightM: kind === "door" ? 2.1 : 1.2,
      sillM: kind === "door" ? 0 : 0.9,
      hinge: "start",
      swing: "in",
      updatedAt: new Date().toISOString()
    };
    recordHistory();
    setLayout({ ...layout, openings: [...(layout.openings ?? []), opening] });
    setSelectedOpeningId(opening.id);
    setSelectedFurnitureId(null);
    setMessage(kind === "door" ? "已添加门：沿墙拖动可调整位置，按 Delete 删除" : "已添加窗：沿墙拖动可调整位置，按 Delete 删除");
  }

  function onWallHitPointerDown(event: React.PointerEvent<SVGLineElement>) {
    if (!layout || !isAdmin || openingTool === "none" || drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    const point = pointFromEvent(event);
    const nearest = nearestLayoutWall(layoutWallsFor(layout), point, 40);
    if (!nearest) {
      setMessage("请点在墙体附近添加门窗");
      return;
    }
    addOpeningAt(nearest.wall, nearest.t);
  }

  function onOpeningPointerDown(
    event: React.PointerEvent<SVGGElement>,
    opening: LayoutOpening,
    wall: LayoutWall
  ) {
    if (!isAdmin || drawing || insertMode) {
      return;
    }
    event.stopPropagation();
    setSelectedOpeningId(opening.id);
    setOpeningTool("none");
    dragRef.current = { kind: "opening-move", openingId: opening.id, wallId: wall.id };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (drawing && layout) {
      const snapped = draftSnap(pointFromEvent(event));
      setDraftCursor(snapped.point);
      setPointerAt(snapped.point);
      setSnapHint(snapped.label);
      const first = draftPoints[0];
      if (draftPoints.length >= 3 && first
        && Math.hypot(snapped.point.x - first.x, snapped.point.y - first.y) <= DRAFT_CLOSE_RADIUS) {
        // 光标回到起点：按当前草稿做闭合校验，不再把重复点算进预览。
        const closed = checkDraftRoom(draftPoints, layout.rooms);
        setDraftIssue(closed.ok ? null : closed.message);
        return;
      }
      const last = draftPoints[draftPoints.length - 1];
      const preview = last && Math.hypot(snapped.point.x - last.x, snapped.point.y - last.y) < 6
        ? draftPoints
        : [...draftPoints, snapped.point];
      const check = preview.length >= 3 ? checkDraftRoom(preview, layout.rooms) : null;
      setDraftIssue(check && !check.ok ? check.message : null);
      return;
    }
    if (insertMode && layout) {
      updateInsertPreview(pointFromEvent(event));
      return;
    }
    if (marquee && layout) {
      const current = pointFromEvent(event);
      const moved = marquee.moved || isMarqueeDrag(marquee.start, current);
      let hits: string[] = [];
      if (moved) {
        const box = marqueeBoxFromPoints(marquee.start, current);
        const graph = layoutGraph(layout);
        hits = marqueeVertexHits(
          box,
          layout.rooms,
          (room, index) => roomWallNodeIds(room, graph)[index] ?? null
        );
        setSnapHint(`${hits.length} 个顶点`);
        setPointerAt(current);
      }
      setMarquee({ ...marquee, current, moved, hits });
      return;
    }
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const point = pointFromEvent(event);
    if (drag.kind === "opening-move") {
      if (!layout) {
        return;
      }
      const walls = layoutWallsFor(layout);
      const nearest = nearestLayoutWall(walls, point, 40);
      const wall = nearest?.wall ?? walls.find((item) => item.id === drag.wallId) ?? null;
      if (!wall) {
        return;
      }
      const t = Math.min(0.98, Math.max(0.02, nearest?.t ?? 0.5));
      setLayout((prev) => prev
        ? {
          ...prev,
          openings: (prev.openings ?? []).map((opening) => opening.id === drag.openingId
            ? {
              ...opening,
              wallId: wall.id,
              t,
              anchor: pointOnWall(wall, t),
              updatedAt: new Date().toISOString()
            }
            : opening)
        }
        : prev);
      return;
    }
    if (drag.kind === "device") {
      setLayout((prev) => prev
        ? {
          ...prev,
          devices: prev.devices.map((device) => device.entityId === drag.entityId ? { ...device, ...point } : device)
        }
        : prev);
      return;
    }
    if (drag.kind === "image") {
      setLayout((prev) => prev
        ? {
          ...prev,
          imageX: Math.round(drag.originX + point.x - drag.startX),
          imageY: Math.round(drag.originY + point.y - drag.startY)
        }
        : prev);
      return;
    }
    if (drag.kind === "furniture-move") {
      if (!layout) {
        return;
      }
      const mpp = metersPerPixel(layout);
      const candidates = collectSnapCandidates(layout.rooms, layoutWallsFor(layout));
      const raw = {
        x: drag.originX + point.x - drag.startX,
        y: drag.originY + point.y - drag.startY
      };
      const snapped = snapPoint(raw, candidates, { thresholdPx: 10, metersPerPixel: mpp });
      const readout = dragReadout({ x: drag.originX, y: drag.originY }, raw, mpp);
      setPointerAt(point);
      setSnapHint(snapped.label ? `${snapped.label} · ${readout.label}` : readout.label);
      setLayout((prev) => prev
        ? {
          ...prev,
          furniture: (prev.furniture ?? []).map((item) => item.id === drag.furnitureId
            ? {
              ...item,
              x: Math.min(prev.width, Math.max(0, Math.round(snapped.point.x))),
              y: Math.min(prev.height, Math.max(0, Math.round(snapped.point.y)))
            }
            : item)
        }
        : prev);
      return;
    }
    const dx = point.x - drag.startX;
    const dy = point.y - drag.startY;
    if (layout && (drag.kind === "room-move" || drag.kind === "room-resize")) {
      setPointerAt(point);
      setSnapHint(dragReadout({ x: drag.startX, y: drag.startY }, point, metersPerPixel(layout)).label);
    }
    const canvas = layout ? { width: layout.width, height: layout.height } : null;

    if (drag.kind === "vertex-move") {
      if (!layout || !canvas) {
        return;
      }
      const result = movePolygonVertex(drag.originPoints, drag.vertexIndex, point, {
        bounds: canvas,
        minEdgeLength: MIN_POLYGON_EDGE
      });
      if (result.error) {
        return;
      }
      const vertex = result.points[drag.vertexIndex];
      const origin = drag.originPoints[drag.vertexIndex];
      const nodeId = drag.nodeId;
      if (!nodeId || !drag.originGraph) {
        // 未挂墙（旧矩形房间）：保留按点编辑的行为。
        setLayout((prev) => prev
          ? {
            ...prev,
            rooms: prev.rooms.map((room) => room.id === drag.roomId
              ? { ...room, ...roomBounds({ x: 0, y: 0, width: 0, height: 0, points: result.points }), points: result.points }
              : room)
          }
          : prev);
        return;
      }
      const graph = translateWallNodes(drag.originGraph, [nodeId], vertex.x - origin.x, vertex.y - origin.y, canvas);
      setLayout((prev) => {
        if (!prev) {
          return prev;
        }
        const next = applyWallGraph(prev, graph);
        return isLayoutGeometryValid(next.rooms) ? next : prev;
      });
      return;
    }

    if (drag.kind === "room-move" && drag.originGraph && drag.nodeIds.length > 0 && canvas) {
      const graph = translateWallNodes(drag.originGraph, drag.nodeIds, dx, dy, canvas);
      setLayout((prev) => {
        if (!prev) {
          return prev;
        }
        const next = applyWallGraph(prev, graph);
        return isLayoutGeometryValid(next.rooms) ? next : prev;
      });
      return;
    }

    if (drag.kind === "room-resize" && drag.originGraph && drag.nodeIds.length > 0 && canvas) {
      const rect = drag.origin;
      let moveX = dx;
      let moveY = dy;
      if (drag.handle.includes("w")) {
        moveX = Math.min(dx, rect.width - MIN_ROOM_SIZE);
      } else {
        moveX = Math.max(dx, MIN_ROOM_SIZE - rect.width);
      }
      if (drag.handle.includes("n")) {
        moveY = Math.min(dy, rect.height - MIN_ROOM_SIZE);
      } else {
        moveY = Math.max(dy, MIN_ROOM_SIZE - rect.height);
      }
      const west = drag.handle.includes("w");
      const north = drag.handle.includes("n");
      const cornerX = west ? rect.x : rect.x + rect.width;
      const cornerY = north ? rect.y : rect.y + rect.height;
      const farX = west ? rect.x + rect.width : rect.x;
      const farY = north ? rect.y + rect.height : rect.y;
      const nodeAt = (x: number, y: number): string[] => drag.nodeIds.filter((id) => {
        const node = drag.originGraph?.nodes.find((item) => item.id === id);
        return Boolean(node) && Math.abs((node as LayoutWallNode).x - x) <= 1 && Math.abs((node as LayoutWallNode).y - y) <= 1;
      });
      const cornerNodes = nodeAt(cornerX, cornerY);
      const horizontalNodes = nodeAt(farX, cornerY);
      const verticalNodes = nodeAt(cornerX, farY);
      if (cornerNodes.length === 0) {
        return;
      }
      let graph = translateWallNodes(drag.originGraph, cornerNodes, moveX, moveY, canvas);
      graph = translateWallNodes(graph, horizontalNodes, 0, moveY, canvas);
      graph = translateWallNodes(graph, verticalNodes, moveX, 0, canvas);
      setLayout((prev) => {
        if (!prev) {
          return prev;
        }
        const next = applyWallGraph(prev, graph);
        return isLayoutGeometryValid(next.rooms) ? next : prev;
      });
      return;
    }

    setLayout((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        rooms: prev.rooms.map((room) => {
          if (room.id !== drag.roomId) {
            return room;
          }
          if (drag.kind === "room-move" && drag.originPoints) {
            const points = drag.originPoints;
            const minX = Math.min(...points.map((item) => item.x));
            const maxX = Math.max(...points.map((item) => item.x));
            const minY = Math.min(...points.map((item) => item.y));
            const maxY = Math.max(...points.map((item) => item.y));
            const clampedDx = Math.min(Math.max(dx, -minX), prev.width - maxX);
            const clampedDy = Math.min(Math.max(dy, -minY), prev.height - maxY);
            const moved = points.map((item) => ({ x: item.x + clampedDx, y: item.y + clampedDy }));
            return { ...room, ...roomBounds({ x: 0, y: 0, width: 0, height: 0, points: moved }), points: moved };
          }
          const rect = drag.kind === "room-move"
            ? moveRoom(drag.origin, prev, dx, dy)
            : resizeRoom(drag.origin, drag.handle, prev, dx, dy);
          return { ...room, ...rect };
        })
      };
    });
  }

  function onPointerUp() {
    if (marquee) {
      if (marquee.moved) {
        // 框选只改选择态：命中节点进入待合并集合，不写布局、不进撤销栈。
        const hits = marquee.hits;
        setMergeNodeIds((current) => applyMarqueeSelection(current, hits, marquee.additive));
        setSelectedVertex(null);
        setSelectedRoomIds([]);
        setMessage(hits.length > 0
          ? `已框选 ${hits.length} 个顶点${marquee.additive ? "（追加）" : ""}；按住 Shift 拖动可继续追加，点「合并顶点」可合并`
          : "框选范围内没有顶点");
      } else if (!marquee.additive) {
        // 移动不足 4px 仍按点击处理：空白处单击清空选择。
        setSelectedRoomIds([]);
        setSelectedVertex(null);
        setSelectedOpeningId(null);
        setSelectedFurnitureId(null);
        setMergeNodeIds([]);
      }
      setMarquee(null);
      setSnapHint(null);
      setPointerAt(null);
      return;
    }
    dragRef.current = null;
    setSnapHint(null);
    setPointerAt(null);
  }

  function onPlanPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (!layout || !isAdmin) {
      return;
    }
    if (drawing) {
      event.preventDefault();
      handleDrawPoint(pointFromEvent(event));
      return;
    }
    if (insertMode) {
      event.preventDefault();
      handleInsertClick(pointFromEvent(event));
      return;
    }
    if (!calibrating) {
      const point = pointFromEvent(event);
      if (canStartMarquee({
        hasImage: Boolean(layout.image),
        imageLocked: layout.imageLocked === true,
        drawing,
        insertMode,
        calibrating
      })) {
        // 从空白处开始拖框；是否真的是框选由 4px 阈值在 pointerup 判定。
        setMarquee({ start: point, current: point, additive: event.shiftKey, moved: false, hits: [] });
        setSelectedVertex(null);
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      setSelectedRoomIds([]);
      setSelectedVertex(null);
      setSelectedOpeningId(null);
      setSelectedFurnitureId(null);
      setMergeNodeIds([]);
      return;
    }
    const point = pointFromEvent(event);
    if (calibrationPoints.length === 0) {
      setCalibrationPoints([point]);
      setMessage("已选择起点，请点击第二个点完成标定");
      return;
    }
    const lengthM = Number(calibrationLength);
    try {
      const calibration = createLayoutCalibration(calibrationPoints[0], point, lengthM);
      setLayout({ ...layout, calibration, scale: calibration.metersPerPixel });
      setCalibrationPoints([]);
      setCalibrating(false);
      setMessage(`比例标定完成：1 像素 ≈ ${calibration.metersPerPixel.toFixed(4)} 米，请保存布局`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "比例标定失败");
    }
  }

  function toggleCalibration() {
    if (!isAdmin) {
      return;
    }
    setCalibrationPoints([]);
    setCalibrating((current) => !current);
    setMessage(calibrating ? "已退出标定" : "请输入实际长度，然后依次点击两个已知点");
  }

  function clearCalibration() {
    if (!layout || !isAdmin) {
      return;
    }
    setCalibrationPoints([]);
    setCalibrating(false);
    setLayout({ ...layout, calibration: null, scale: null });
    setMessage("已清除比例标定");
  }

  /** 绘制落点吸附：墙角 / 墙端优先，其次贴到已有墙线，保证新房间能与已有墙共用节点。 */
  function draftSnap(raw: LayoutPoint): { point: LayoutPoint; label: string | null } {
    if (!layout) {
      return { point: raw, label: null };
    }
    const walls = layoutWallsFor(layout);
    const candidates = collectSnapCandidates(layout.rooms, walls);
    return snapDraftPoint(raw, candidates, walls, {
      thresholdPx: 14,
      metersPerPixel: metersPerPixel(layout)
    });
  }

  function startDrawing() {
    if (!isAdmin) {
      return;
    }
    setCalibrating(false);
    setCalibrationPoints([]);
    setOpeningTool("none");
    setInsertMode(false);
    setInsertPreview(null);
    setDrawing(true);
    setDraftPoints([]);
    setDraftCursor(null);
    setDraftIssue(null);
    setSelectedRoomIds([]);
    setSelectedVertex(null);
    setMergeNodeIds([]);
    setSelectedOpeningId(null);
    setSelectedFurnitureId(null);
    setMessage("画房间：依次点击落点，点回起点、双击或按回车闭合成房间；Esc 取消，Backspace 删除上一个点");
  }

  function cancelDrawing() {
    setDrawing(false);
    setDraftPoints([]);
    setDraftCursor(null);
    setDraftIssue(null);
    setSnapHint(null);
    setMessage("已取消绘制房间");
  }

  function toggleDrawing() {
    if (drawing) {
      cancelDrawing();
    } else {
      startDrawing();
    }
  }

  function handleDrawPoint(raw: LayoutPoint) {
    if (!layout) {
      return;
    }
    const first = draftPoints[0];
    if (draftPoints.length >= 3 && first && Math.hypot(raw.x - first.x, raw.y - first.y) <= DRAFT_CLOSE_RADIUS) {
      finishDrawing();
      return;
    }
    const snapped = draftSnap(raw);
    const last = draftPoints[draftPoints.length - 1];
    // 双击的第二下会落在同一点上，这里直接忽略，避免多出一个重合顶点。
    if (last && Math.hypot(snapped.point.x - last.x, snapped.point.y - last.y) < 6) {
      return;
    }
    const next = [...draftPoints, snapped.point];
    setDraftPoints(next);
    setDraftCursor(snapped.point);
    const check = checkDraftRoom(next, layout.rooms);
    setDraftIssue(next.length >= 3 && !check.ok ? check.message : null);
  }

  function finishDrawing() {
    if (!layout || !drawing) {
      return;
    }
    if (draftPoints.length < 3) {
      setMessage("至少需要 3 个顶点才能闭合成房间");
      return;
    }
    const check: DraftCheck = checkDraftRoom(draftPoints, layout.rooms);
    if (!check.ok) {
      setMessage(`无法闭合：${check.message}`);
      return;
    }
    const shape = draftRoomShape(draftPoints);
    const room: LayoutRoom = {
      id: createRoomId(),
      name: `房间 ${layout.rooms.length + 1}`,
      x: shape.x,
      y: shape.y,
      width: shape.width,
      height: shape.height,
      points: shape.points
    };
    recordHistory();
    // 重建墙图：与已有房间重合的边会去重成一段共享墙，两侧房间都引用它。
    setLayout(rebuildWallGraph({ ...layout, rooms: [...layout.rooms, room] }));
    setDrawing(false);
    setDraftPoints([]);
    setDraftCursor(null);
    setDraftIssue(null);
    setSnapHint(null);
    setSelectedRoomIds([room.id]);
    setSelectedVertex(null);
    setMessage(
      `已用 ${shape.points.length} 个顶点创建房间；与已有墙重合的边已去重成共享墙，确认后点「保存布局」`
    );
  }

  /** 把选中的多个墙节点合并成一个：先合并、重建墙图，再校验；失败即回滚。 */
  function mergeSelectedVertices() {
    if (!layout || !isAdmin || mergeNodeIds.length < 2) {
      return;
    }
    const mpp = metersPerPixel(layout);
    const plan = planWallNodeMerge(
      { wallNodes: layout.wallNodes, walls: layout.walls, rooms: layout.rooms },
      mergeNodeIds,
      { wallHalfThicknessPx: wallHalfThicknessPx(layout), metersPerPixel: mpp }
    );
    if (!plan.ok) {
      // 合并结果没有写入布局，提示后仍停留在合并前状态。
      setMessage(plan.reason ?? "合并失败，已回滚到合并前状态");
      return;
    }
    recordHistory();
    setLayout({
      ...layout,
      wallNodes: plan.graph.nodes,
      walls: plan.graph.walls,
      rooms: plan.rooms
    });
    setMergeNodeIds([]);
    setSelectedVertex(null);
    const snappedNote = plan.snapped > 0 ? `，并吸附了 ${plan.snapped} 个近邻节点` : "";
    setMessage(
      `已把 ${mergeNodeIds.length} 个顶点合并到 (${plan.target?.x}, ${plan.target?.y})${snappedNote}，重合墙段去重为共享墙；可撤销`
    );
  }

  function renameRoom(roomId: string, name: string) {
    setLayout((prev) => prev
      ? { ...prev, rooms: prev.rooms.map((room) => room.id === roomId ? { ...room, name } : room) }
      : prev);
  }

  function removeSelectedRooms() {
    if (!layout || !isAdmin || selectedRoomIds.length === 0) {
      return;
    }
    recordHistory();
    setLayout(rebuildWallGraph({ ...layout, rooms: layout.rooms.filter((room) => !selectedRoomIds.includes(room.id)) }));
    setSelectedRoomIds([]);
    setSelectedVertex(null);
    setMessage("已删除选中房间，保存布局后生效");
  }

  function mergeSelectedRooms() {
    if (!layout || !isAdmin) {
      return;
    }
    const rooms = layout.rooms.filter((room) => selectedRoomIds.includes(room.id));
    if (rooms.length < 2) {
      setMessage("请按住 Ctrl / Shift 点击至少两个房间，再执行合并");
      return;
    }
    try {
      const points = unionRoomsToPolygon(rooms);
      const bounds = roomBounds({ x: 0, y: 0, width: 0, height: 0, points });
      recordHistory();
      const merged: LayoutRoom = {
        id: createRoomId(),
        name: "合并房间",
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        points
      };
      setLayout(rebuildWallGraph({
        ...layout,
        rooms: [...layout.rooms.filter((room) => !selectedRoomIds.includes(room.id)), merged]
      }));
      setSelectedRoomIds([merged.id]);
      setSelectedVertex(null);
      setMessage(`已合并 ${rooms.length} 个房间为自由形状，内部拼块已移除；保存布局后生效`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "房间合并失败");
    }
  }

  async function detectRooms() {
    if (!layout || !layout.image || !isAdmin) {
      return;
    }
    setDetecting(true);
    setMessage("正在分析底图线条与闭合区域…");
    try {
      const response = await fetch(
        `${apiUrl("/layout/image")}?v=${encodeURIComponent(layout.image)}`,
        { credentials: "same-origin" }
      );
      if (!response.ok) {
        throw new Error(`底图读取失败：HTTP ${response.status}`);
      }
      const decoded = await decodeImage(await response.blob());
      const maxSide = 640;
      const ratio = Math.min(1, maxSide / Math.max(decoded.width, decoded.height));
      const sampleWidth = Math.max(1, Math.round(decoded.width * ratio));
      const sampleHeight = Math.max(1, Math.round(decoded.height * ratio));
      let pixels: ImageData;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = sampleWidth;
        canvas.height = sampleHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
          throw new Error("当前浏览器不支持画布分析");
        }
        context.drawImage(decoded.source, 0, 0, sampleWidth, sampleHeight);
        pixels = context.getImageData(0, 0, sampleWidth, sampleHeight);
      } finally {
        decoded.dispose();
      }

      const wallMask = rgbaToWallMask(pixels.data, sampleWidth, sampleHeight);
      const groups = detectEnclosedRegionGroups(wallMask, sampleWidth, sampleHeight);
      const display = {
        x: layout.imageX,
        y: layout.imageY,
        width: layout.width * layout.imageScale,
        height: layout.height * layout.imageScale
      };
      const canvasSize = { width: layout.width, height: layout.height };
      const warnings: string[] = [];
      let compositeCount = 0;
      const detected: Array<RoomRect & { points: LayoutPoint[] | null }> = [];

      for (const group of groups) {
        warnings.push(...group.warnings);
        const mappedRects: RoomRect[] = [];
        for (const rect of group.rects) {
          const mappedRect = mapPixelRegionToCanvas(
            rect,
            { width: sampleWidth, height: sampleHeight },
            display,
            canvasSize,
            { minSide: 1 }
          );
          if (mappedRect && mappedRect.width > 0 && mappedRect.height > 0) {
            mappedRects.push({
              x: mappedRect.x,
              y: mappedRect.y,
              width: mappedRect.width,
              height: mappedRect.height
            });
          }
        }
        if (mappedRects.length === 0) {
          continue;
        }
        let points: LayoutPoint[] | null = null;
        try {
          const polygon = unionRectanglesToPolygon(mappedRects);
          if (polygon.length > 4) {
            points = polygon;
            compositeCount += 1;
          }
        } catch (error) {
          warnings.push(
            `一个区域无法生成单一组合轮廓，已退回外接矩形（${error instanceof Error ? error.message : "未知错误"}）`
          );
        }
        const bounds = points
          ? roomBounds({ x: 0, y: 0, width: 0, height: 0, points })
          : (() => {
            const minX = Math.min(...mappedRects.map((rect) => rect.x));
            const minY = Math.min(...mappedRects.map((rect) => rect.y));
            const maxX = Math.max(...mappedRects.map((rect) => rect.x + rect.width));
            const maxY = Math.max(...mappedRects.map((rect) => rect.y + rect.height));
            return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
          })();
        if (bounds.width <= 0 || bounds.height <= 0) {
          continue;
        }
        detected.push({ ...bounds, points });
      }

      if (detected.length === 0) {
        setMessage("未识别到闭合房间：底图可能是拍照/低对比图，或墙体有较大断口。可调整缩放后重试，或手动添加房间。");
        return;
      }
      if (layout.rooms.length > 0 && !window.confirm(
        `将用识别出的 ${detected.length} 个房间替换现有 ${layout.rooms.length} 个房间，继续？`
      )) {
        setMessage("已取消自动识别");
        return;
      }
      const rooms: LayoutRoom[] = detected.map((room, index) => ({
        id: createRoomId(),
        name: `房间 ${index + 1}`,
        x: room.x,
        y: room.y,
        width: room.width,
        height: room.height,
        ...(room.points ? { points: room.points } : {})
      }));
      recordHistory();
      setLayout(rebuildWallGraph({ ...layout, rooms }));
      setSelectedRoomIds(rooms[0] ? [rooms[0].id] : []);
      setSelectedVertex(null);
      const uniqueWarnings = [...new Set(warnings)];
      const detail = compositeCount > 0
        ? `，其中 ${compositeCount} 个组合房间已按行区间合并为矩形并求并集，内部无拼块`
        : "";
      const warningText = uniqueWarnings.length > 0
        ? `。注意：${uniqueWarnings.join("；")}，请检查门洞断线或手动修正`
        : "";
      setMessage(
        `已识别 ${rooms.length} 个房间${detail}${warningText}。可拖动房间/顶点或删除误识别项，确认后保存布局`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "自动识别失败");
    } finally {
      setDetecting(false);
    }
  }

  function addDevice() {
    if (!layout || !selected || !isAdmin) {
      return;
    }
    if (layout.devices.some((device) => device.entityId === selected)) {
      setMessage("该设备已加入布局");
      return;
    }
    recordHistory();
    setLayout({ ...layout, devices: [...layout.devices, { entityId: selected, x: 100, y: 100 }] });
  }

  async function save() {
    if (!layout) {
      return;
    }
    const mpp = metersPerPixel(layout);
    const overlaps = classifyRoomOverlaps(layout.rooms, {
      wallHalfThicknessPx: wallHalfThicknessPx(layout),
      metersPerPixel: mpp
    }).filter((detail) => detail.kind === "overlap");
    if (overlaps.length > 0) {
      // 只有真重叠才拦；一两像素的边界贴合已经按共享墙处理。
      const worst = [...overlaps].sort((left, right) => right.ratio - left.ratio)[0];
      const squareMeters = mpp ? worst.area * mpp ** 2 : null;
      const areaText = squareMeters !== null ? `${squareMeters.toFixed(2)} m²` : `${Math.round(worst.area)} px²`;
      setMessage(
        `房间「${worst.names[0]}」与「${worst.names[1]}」重叠 ${areaText}（占较小房间 ${(worst.ratio * 100).toFixed(1)}%），保存已被阻止；锁定底图后在空白处拖框选中两处顶点，再点「合并顶点」修正，或直接拖开边界`
      );
      return;
    }
    try {
      const payload = {
        ...layout,
        openings: layout.openings ?? [],
        furniture: layout.furniture ?? [],
        wallNodes: layout.wallNodes ?? [],
        walls: layout.walls ?? [],
        layoutFormat: LAYOUT_FORMAT_WALLS,
        features: [...new Set([
          ...(layout.features ?? []),
          LAYOUT_FEATURE_OPENINGS,
          LAYOUT_FEATURE_FURNITURE,
          LAYOUT_FEATURE_WALLS
        ])]
      };
      const saved = await api<Layout>("/layout", { method: "PUT", body: JSON.stringify(payload) });
      setLayout(withDefaults(saved));
      setMessage("布局已保存");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function onImageSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) {
      return;
    }
    if (!IMAGE_TYPES.includes(file.type)) {
      setMessage("底图仅支持 PNG / JPEG / WebP 图片");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage("底图不能超过 5MB");
      return;
    }
    setUploading(true);
    setMessage("");
    try {
      const dataUrl = await readAsDataUrl(file);
      const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
      const result = await api<{ image: string }>("/layout/image", {
        method: "POST",
        body: JSON.stringify({ type: file.type, data })
      });
      setLayout((prev) => prev ? {
        ...prev,
        image: result.image,
        imageX: 0,
        imageY: 0,
        imageScale: 1,
        calibration: null,
        scale: null
      } : prev);
      setMessage("底图已导入，可点「自动识别房间」生成房间，或手动添加后拖动调整");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "底图上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function removeImage() {
    if (!layout || !isAdmin) {
      return;
    }
    try {
      await api("/layout/image", { method: "DELETE" });
      setLayout({ ...layout, image: null });
      setMessage("底图已删除");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "删除底图失败");
    }
  }

  function fitImage() {
    setLayout((prev) => prev ? { ...prev, imageX: 0, imageY: 0, imageScale: 1 } : prev);
  }

  if (!layout) {
    return <div className="center">正在加载布局…</div>;
  }

  const imageUrl = layout.image ? `${apiUrl("/layout/image")}?v=${encodeURIComponent(layout.image)}` : null;
  const mpp = metersPerPixel(layout);
  const selectedRooms = layout.rooms.filter((room) => selectedRoomIds.includes(room.id));
  const selectedRoom = selectedRooms.length === 1 ? selectedRooms[0] : null;
  const planWalls = layoutWallsFor(layout);
  const planGraph = layoutGraph(layout);
  const mergeNodes = (layout.wallNodes ?? []).filter((node) => mergeNodeIds.includes(node.id));
  // 两点合并是最常见的情形：预览落点；框选多个顶点时只高亮，不再画目标环以免遮挡。
  const mergePreview = mergeNodes.length === 2
    ? {
      x: Math.round(mergeNodes.reduce((sum, node) => sum + node.x, 0) / mergeNodes.length),
      y: Math.round(mergeNodes.reduce((sum, node) => sum + node.y, 0) / mergeNodes.length)
    }
    : null;
  /** 草稿顶点 + 光标组成的预览线，闭合前实时显示。 */
  const draftPreview = drawing
    ? [...draftPoints, ...(draftCursor ? [draftCursor] : [])]
    : [];
  const draftSegments = draftPreview.slice(1).map((point, index) => {
    const from = draftPreview[index];
    const length = Math.hypot(point.x - from.x, point.y - from.y);
    return {
      from,
      to: point,
      label: mpp ? `${(length * mpp).toFixed(2)} m` : `${Math.round(length)} px`
    };
  });
  const roomOverlaps = classifyRoomOverlaps(layout.rooms, {
    wallHalfThicknessPx: wallHalfThicknessPx(layout),
    metersPerPixel: mpp
  }).filter((detail) => detail.kind === "overlap");
  const openingSet = resolveOpenings(layout.openings ?? [], planWalls, mpp);
  const grid = gridPlan(mpp);
  const scaleBar = scaleBarPlan(mpp);
  const exteriorWallPx = mpp ? Math.max(3, (layout.wallThicknessM ?? 0.12) / mpp) : 10;
  // 每面墙上的洞口区间，墙带按它切出真实缺口。
  const openingsByWall = new Map<string, Array<{ id: string; kind: "door" | "window"; centerU: number; width: number; opening: LayoutOpening }>>();
  for (const item of openingSet.resolved) {
    const list = openingsByWall.get(item.wall.id) ?? [];
    list.push({ id: item.opening.id, kind: item.opening.kind, centerU: item.distance, width: item.width, opening: item.opening });
    openingsByWall.set(item.wall.id, list);
  }
  const areaSummary = summarizeRoomAreas(layout.rooms, mpp);
  const sortedAreas = sortRoomAreas(areaSummary.rooms, areaSort);
  const selectedOpening = (layout.openings ?? []).find((opening) => opening.id === selectedOpeningId) ?? null;
  const selectedFurniture = (layout.furniture ?? []).find((item) => item.id === selectedFurnitureId) ?? null;
  const selectedDevice = layout.devices.find((device) => device.entityId === selected) ?? null;
  const selectedDeviceEntity = selectedDevice
    ? entities.find((entity) => entity.id === selectedDevice.entityId) ?? null
    : null;
  const selectedDeviceAutoModel = deviceModelForDomain(selectedDeviceEntity?.domain);
  const dimensions = showDimensions ? wallDimensionChain(planWalls, mpp) : [];
  const history = historyRef.current;
  const roomUnitFactor = mpp ?? 1;
  const roomUnitLabel = mpp ? "米" : "像素";
  const openingWarnings = [
    ...roomOverlaps.map((overlap) => (
      `房间「${overlap.names[0]}」与「${overlap.names[1]}」重叠：重叠区域会生成穿模墙体，保存已被阻止；锁定底图后在空白处拖框选中两处顶点，再点「合并顶点」修正`
    )),
    ...(openingSet.unattached.length > 0
      ? [`有 ${openingSet.unattached.length} 个门窗未附着到墙体，请拖动到墙边重新挂载`]
      : [])
  ];

  return (
    <div className="stack">
      <PageHeader
        eyebrow="空间编排"
        title="2D / 3D 户型"
        subtitle="导入户型图作为底图，做两点比例标定后可查看房间面积；切换到 3D 查看墙体挤出与设备悬浮位置。"
        actions={
          isAdmin ? (
            <button className="btn" onClick={() => void save()}>
              <Icon name="save" size={15} />
              保存布局
            </button>
          ) : (
            <span className="chip chip-muted">只读权限</span>
          )
        }
      />

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="视图切换">
          <button
            type="button"
            className={viewMode === "2d" ? "active" : ""}
            aria-pressed={viewMode === "2d"}
            onClick={() => setViewMode("2d")}
          >
            2D
          </button>
          <button
            type="button"
            className={viewMode === "3d" ? "active" : ""}
            aria-pressed={viewMode === "3d"}
            onClick={() => setViewMode("3d")}
          >
            3D
          </button>
        </div>
        <span className="toolbar-sep" aria-hidden="true" />
        <button
          className="btn ghost small"
          disabled={!canUndo(history)}
          title="撤销上一步布局编辑（Ctrl+Z）"
          onClick={undo}
        >
          撤销{history.past.length > 0 ? ` ${history.past.length}` : ""}
        </button>
        <button
          className="btn ghost small"
          disabled={!canRedo(history)}
          title="重做布局编辑（Ctrl+Shift+Z）"
          onClick={redo}
        >
          重做{history.future.length > 0 ? ` ${history.future.length}` : ""}
        </button>
        <button
          className={showDimensions ? "btn ghost small active" : "btn ghost small"}
          aria-pressed={showDimensions}
          title="在平面图上显示墙体逐段尺寸"
          onClick={() => setShowDimensions((value) => !value)}
        >
          尺寸链
        </button>
        <span className="toolbar-sep" aria-hidden="true" data-history={historyVersion} />
        {isAdmin ? (
          <>
            <button
              className={drawing ? "btn ghost small active" : "btn ghost small"}
              aria-pressed={drawing}
              title="进入后逐个点击落点绘制房间，点回起点、双击或回车闭合，Esc 取消"
              onClick={toggleDrawing}
            >
              <Icon name="layout" size={15} />
              {drawing ? `绘制中 ${draftPoints.length} 点` : "画房间"}
            </button>
            {drawing && (
              <>
                <button className="btn ghost small" onClick={finishDrawing}>
                  闭合成房间
                </button>
                <button className="btn ghost small" onClick={cancelDrawing}>
                  取消绘制
                </button>
              </>
            )}
            <button
              className={insertMode ? "btn ghost small active" : "btn ghost small"}
              aria-pressed={insertMode}
              title="进入后把光标移到房间墙边线上，点击即可在最近的边插入顶点；Esc 退出"
              onClick={toggleInsertMode}
            >
              加点
            </button>
            {mergeNodeIds.length >= 2 && (
              <button
                className="btn ghost small"
                title="把选中的墙角合并成同一个节点：锁定底图后在空白处拖框选点，或按住 Shift 点选多个顶点；重合墙段自动去重为共享墙"
                onClick={mergeSelectedVertices}
              >
                合并顶点 ({mergeNodeIds.length})
              </button>
            )}
            {mergeNodeIds.length > 0 && (
              <button className="btn ghost small" onClick={() => setMergeNodeIds([])}>
                清空顶点选择
              </button>
            )}
            {selectedRoom && (
              <label className="inline-field">
                <span>房间名</span>
                <input
                  className="room-name-input"
                  value={selectedRoom.name}
                  onChange={(event) => renameRoom(selectedRoom.id, event.target.value)}
                />
              </label>
            )}
            {selectedVertex && selectedRooms.some((room) => room.id === selectedVertex.roomId) && (
              <button className="btn ghost small danger" onClick={deleteSelectedVertex}>
                删除顶点
              </button>
            )}
            {selectedRooms.length > 0 && (
              <button className="btn ghost small danger" onClick={removeSelectedRooms}>
                {selectedRooms.length === 1 ? "删除房间" : `删除选中 ${selectedRooms.length} 个`}
              </button>
            )}
            {selectedRooms.length >= 2 && (
              <button className="btn ghost small" onClick={mergeSelectedRooms}>
                <Icon name="layout" size={15} />
                合并选中 ({selectedRooms.length})
              </button>
            )}
            <span className="toolbar-sep" aria-hidden="true" />
            <label className="inline-field">
              <span>墙高</span>
              <input
                className="calibration-input"
                type="number"
                min="1.8"
                max="4.5"
                step="0.1"
                value={layout.wallHeightM ?? 2.7}
                onChange={(event) => setLayout({ ...layout, wallHeightM: Number(event.target.value) })}
              />
              <span>米</span>
            </label>
            <label className="inline-field">
              <span>墙厚</span>
              <input
                className="calibration-input"
                type="number"
                min="0.04"
                max="0.6"
                step="0.02"
                value={layout.wallThicknessM ?? 0.12}
                onChange={(event) => setLayout({ ...layout, wallThicknessM: Number(event.target.value) })}
              />
              <span>米</span>
            </label>
            <span className="toolbar-sep" aria-hidden="true" />
            <button
              className={openingTool === "door" ? "btn ghost small active" : "btn ghost small"}
              aria-pressed={openingTool === "door"}
              onClick={() => setOpeningTool(openingTool === "door" ? "none" : "door")}
            >
              加门
            </button>
            <button
              className={openingTool === "window" ? "btn ghost small active" : "btn ghost small"}
              aria-pressed={openingTool === "window"}
              onClick={() => setOpeningTool(openingTool === "window" ? "none" : "window")}
            >
              加窗
            </button>
            {selectedOpening && (
              <button className="btn ghost small danger" onClick={deleteSelectedOpening}>
                删除门窗
              </button>
            )}
            <span className="toolbar-sep" aria-hidden="true" />
            <label className="inline-field">
              <span>实际长度</span>
              <input
                className="calibration-input"
                type="number"
                min="0.1"
                step="0.1"
                value={calibrationLength}
                onChange={(event) => setCalibrationLength(event.target.value)}
              />
              <span>米</span>
            </label>
            <button
              className={calibrating ? "btn ghost small active" : "btn ghost small"}
              onClick={toggleCalibration}
            >
              两点标定
            </button>
            {layout.calibration && (
              <button className="btn ghost small danger" onClick={clearCalibration}>
                清除标定
              </button>
            )}
            <span className="toolbar-sep" aria-hidden="true" />
            <label className="inline-field">
              <span>来源</span>
              <select
                value={deviceSource}
                onChange={(event) => {
                  const next = event.target.value;
                  setDeviceSource(next);
                  const options = filterBySource(entities, next);
                  if (options.length > 0 && !options.some((entity) => entity.id === selected)) {
                    setSelected(options[0].id);
                  }
                }}
              >
                <option value="all">全部来源</option>
                {deviceSourceOptions.map((option) => (
                  <option key={option.source} value={option.source}>{option.label}（{option.count}）</option>
                ))}
              </select>
            </label>
            <label className="inline-field">
              <span>设备</span>
              <select value={selected} onChange={(event) => setSelected(event.target.value)}>
                {deviceGroups.length === 0 && <option value="">该来源下暂无设备</option>}
                {deviceGroups.map((group) => (
                  <optgroup key={group.source} label={`${group.label}（${group.items.length}）`}>
                    {group.items.map((entity) => (
                      <option key={entity.id} value={entity.id}>{entity.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button className="btn ghost small" onClick={addDevice}>
              <Icon name="entities" size={15} />
              添加设备点
            </button>
            <span className="toolbar-sep" aria-hidden="true" />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="visually-hidden"
              onChange={(event) => void onImageSelected(event)}
            />
            <button
              className="btn ghost small"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <Icon name="auto" size={15} />
              {uploading ? "导入中…" : layout.image ? "替换底图" : "导入底图"}
            </button>
            {layout.image && viewMode === "2d" && (
              <button
                className="btn ghost small"
                disabled={detecting}
                onClick={() => void detectRooms()}
              >
                <Icon name="bolt" size={15} />
                {detecting ? "识别中…" : "自动识别房间"}
              </button>
            )}
            {layout.image && (
              <button
                className={layout.imageLocked === true ? "btn ghost small active" : "btn ghost small"}
                aria-pressed={layout.imageLocked === true}
                title={layout.imageLocked === true
                  ? "底图已锁定：不可拖动、缩放，也不参与点选；点击解锁"
                  : "锁定底图后可在空白处拖框选点，底图不会被误拖"}
                onClick={toggleImageLock}
              >
                <Icon name="lock" size={15} />
                {layout.imageLocked === true ? "底图已锁" : "锁定底图"}
              </button>
            )}
            {layout.image && (
              <button className="btn ghost small danger" onClick={() => void removeImage()}>
                删除底图
              </button>
            )}
          </>
        ) : (
          <span className="muted small">编辑户型需要管理员权限</span>
        )}
        {message && <span className="toolbar-note">{message}</span>}
      </div>

      {layout.image && isAdmin && viewMode === "2d" && (
        <div className="toolbar plan-image-bar">
          <label className="inline-field">
            <span>缩放</span>
            <input
              type="range"
              min="0.1"
              max="3"
              step="0.05"
              value={layout.imageScale}
              disabled={layout.imageLocked === true}
              onChange={(event) => setLayout({ ...layout, imageScale: Number(event.target.value) })}
            />
            <span className="range-value">{layout.imageScale.toFixed(2)}×</span>
          </label>
          <label className="inline-field">
            <span>透明度</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={layout.imageOpacity}
              onChange={(event) => setLayout({ ...layout, imageOpacity: Number(event.target.value) })}
            />
            <span className="range-value">{Math.round(layout.imageOpacity * 100)}%</span>
          </label>
          <button className="btn ghost small" disabled={layout.imageLocked === true} onClick={fitImage}>适配画布</button>
          <span className="toolbar-note">
            {layout.imageLocked === true
              ? "底图已锁定：不可拖动、不可缩放；解锁后才能调整对齐"
              : "在画布上拖动底图可对齐，调整后点「保存布局」持久化"}
          </span>
        </div>
      )}

      {viewMode === "2d" && mpp !== null && (
        <div className="toolbar plan-calibration-bar">
          <span>比例尺</span>
          <strong>{mpp.toFixed(4)} 米 / 像素</strong>
          {layout.calibration && (
            <span className="muted">
              标定长度 {layout.calibration.lengthM} 米
            </span>
          )}
          <span className="muted">房间面积按标定结果自动换算</span>
        </div>
      )}

      <section className="area-board" aria-label="全屋面积看板">
        <div className="area-board-summary">
          <p className="eyebrow">全屋面积</p>
          <strong className="area-total">
            {areaSummary.rooms.length === 0 ? "—" : `${areaSummary.totalM2.toFixed(1)} m²`}
          </strong>
          <div className="area-meta">
            <span className={areaSummary.calibrated ? "chip chip-ok" : "chip chip-warn"}>
              {areaSummary.calibrated ? "已标定" : "未标定 · 估算"}
            </span>
            <span className="muted small">
              {areaSummary.rooms.length} 个房间
              {areaSummary.largest ? ` · 最大 ${areaSummary.largest.name} ${areaSummary.largest.areaM2.toFixed(1)} m²` : ""}
            </span>
          </div>
          <span className="muted small">
            {areaSummary.calibrated
              ? `按 ${areaSummary.metersPerPixel.toFixed(4)} 米/像素换算`
              : `按名义比例 ${areaSummary.metersPerPixel.toFixed(2)} 米/像素估算，仅用于参考`}
          </span>
          {!areaSummary.calibrated && (
            <div className="area-callout">
              <p>未完成比例标定，上面是估算值。完成两点标定后按真实尺寸换算。</p>
              {isAdmin && (
                <button
                  className="btn ghost small"
                  onClick={() => {
                    setViewMode("2d");
                    if (!calibrating) {
                      toggleCalibration();
                    }
                  }}
                >
                  <Icon name="layout" size={14} />
                  {calibrating ? "正在标定中" : "去标定"}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="area-board-list">
          <div className="area-board-head">
            <span className="panel-group-label">房间清单</span>
            <div className="panel-chips">
              <button
                className={areaSort === "area" ? "chip active" : "chip"}
                aria-pressed={areaSort === "area"}
                onClick={() => setAreaSort("area")}
              >
                按面积
              </button>
              <button
                className={areaSort === "name" ? "chip active" : "chip"}
                aria-pressed={areaSort === "name"}
                onClick={() => setAreaSort("name")}
              >
                按名称
              </button>
            </div>
          </div>
          {sortedAreas.length === 0 ? (
            <p className="muted small">还没有房间，添加房间或自动识别后这里会汇总面积。</p>
          ) : (
            <ol className="area-list">
              {sortedAreas.map((entry) => (
                <li key={entry.id}>
                  <span className="area-name" title={entry.name}>{entry.name}</span>
                  <span className="area-bar" aria-hidden="true">
                    <i style={{ width: `${Math.max(2, Math.round(entry.share * 100))}%` }} />
                  </span>
                  <span className="area-value">
                    {entry.areaM2.toFixed(1)} m²
                    <em>{Math.round(entry.share * 100)}%</em>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      <div className="plan-workspace">
      <div className="plan-shell">
        <div className="plan-legend">
          <span><i className="legend-dot room" aria-hidden="true" />房间区域</span>
          <span><i className="legend-dot device" aria-hidden="true" />设备节点</span>
          {viewMode === "2d" && <span><i className="legend-dot opening" aria-hidden="true" />门窗洞口</span>}
          {viewMode === "2d" && <span><i className="legend-dot furniture" aria-hidden="true" />程序化家具</span>}
          {viewMode === "2d" && layout.image && <span><i className="legend-dot image" aria-hidden="true" />导入底图</span>}
          {viewMode === "2d" && layout.calibration && <span><i className="legend-dot calibration" aria-hidden="true" />比例标定</span>}
          <span className="muted">
            {viewMode === "3d"
              ? "WebGL 预览支持拖动旋转、滚轮或双指缩放，墙体按真实墙高墙厚完整渲染、门窗真实开洞，旋转时墙体几何不变；设备按类型渲染为灯具、空调、音箱等模型并随状态发光，单击设备开关，双击或长按（450ms）打开面板；没有 WebGL 或低端设备会自动回退到 SVG 轴测视图，交互完全一致"
              : layout.image && isAdmin
                ? "拖动底图对齐（点「锁定底图」后可在空白处拖框选点）；拖动房间改位置，矩形选中后拖四角改尺寸；自由形状选中后拖顶点、点「加点」再点墙边线插入顶点；按住 Ctrl / Shift 可多选并合并"
                : isAdmin
                  ? "拖动房间改位置；按住 Ctrl / Shift 点击可多选并合并；拖入右侧家具库中的家具即可布置"
                  : "拖动设备节点调整位置"}
          </span>
        </div>
        {viewMode === "2d" && isAdmin && (
          <p className="plan-hint">
            点「画房间」后逐个点击落点，实时预览连线，点回起点、双击或回车闭合成房间，Esc 取消；绘制时会吸附已有墙角与墙线。
            拖动房间改位置，拖顶点改形状；点「加点」后在墙边线上点击插入顶点（悬停显示插入位置），选中顶点按 Delete 删除；按住 Shift 点顶点可跨房间多选，再点「合并顶点」把它们并成同一个节点，重合墙段自动去重为共享墙（可撤销）。
            锁定底图后，在空白处按住左键拖出选框可框选顶点（落在框内或距框边 6px 内都算命中，Shift 拖动为追加，移动不足 4px 视为点击）。
            按住 Ctrl / Shift 点房间可多选并合并成一个房间。点「加门」「加窗」后在墙体附近点击挂载，沿墙拖动可调整位置或换墙。
            家具从右侧家具库拖入平面图，拖动时显示吸附距离与角度，按 R 或用属性面板旋转。
          </p>
        )}
        {openingWarnings.length > 0 && (
          <div className="plan-warnings" role="status">
            {openingWarnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}
        {viewMode === "2d" && layout.image && isAdmin && (
          <p className="plan-hint">
            自动识别只对深色线条围成的闭合空白区域做矩形近似：门洞断线、低对比扫描、拍照倾斜或家具遮挡都会影响结果，识别后请拖动、缩放或删除修正。
          </p>
        )}
        {viewMode === "3d" ? (
          <Plan3D
            layout={layout}
            entities={entities}
            isAdmin={isAdmin}
            onCommand={runCommand}
            onMessage={setMessage}
            onRemoveDevice={removeDevice}
          />
        ) : (
        <svg
          ref={svgRef}
          className={[
            "plan-canvas",
            calibrating ? "calibrating" : "",
            drawing ? "drawing" : ""
          ].filter(Boolean).join(" ")}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          style={{ touchAction: "none" }}
          onPointerDown={onPlanPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={drawing ? () => finishDrawing() : undefined}
          onDragOver={(event) => {
            if (isAdmin && !calibrating) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={onPlanDrop}
        >
          <defs>
            <pattern id="plan-grid" width={grid.stepPx} height={grid.stepPx} patternUnits="userSpaceOnUse">
              <path className="plan-grid-line" d={`M${grid.stepPx} 0H0v${grid.stepPx}`} fill="none" strokeWidth="1" />
            </pattern>
            <pattern id="plan-wood" width="46" height="13" patternUnits="userSpaceOnUse">
              <rect className="plan-wood-base" width="46" height="13" />
              <path className="plan-wood-seam" d="M0 12.5H46M22 0v12.5" fill="none" strokeWidth="0.8" />
            </pattern>
            <pattern id="plan-tile" width="26" height="26" patternUnits="userSpaceOnUse">
              <rect className="plan-tile-base" width="26" height="26" />
              <path className="plan-tile-seam" d="M25.5 0v26M0 25.5h26" fill="none" strokeWidth="0.9" />
            </pattern>
          </defs>
          <rect width={layout.width} height={layout.height} fill="url(#plan-grid)" />
          {imageUrl && (
            <image
              className={isAdmin ? "plan-image editable" : "plan-image"}
              href={imageUrl}
              x={layout.imageX}
              y={layout.imageY}
              width={layout.width * layout.imageScale}
              height={layout.height * layout.imageScale}
              preserveAspectRatio="xMidYMid meet"
              opacity={layout.imageOpacity}
              pointerEvents={layout.imageLocked === true ? "none" : "auto"}
              onPointerDown={onImagePointerDown}
            />
          )}
          {layout.rooms.map((room) => {
            const outline = roomOutline(room);
            const editable = isAdmin && !calibrating;
            const selected = selectedRoomIds.includes(room.id);
            const rectangle = !Array.isArray(room.points) || room.points.length === 0;
            return (
              <g
                key={room.id}
                className={editable ? "room-group editable" : "room-group"}
                onPointerDown={editable ? (event) => onRoomPointerDown(event, room) : undefined}
              >
                <polygon
                  className={[
                    "room-shape",
                    floorKindForRoom(room.name) === "tile" ? "room-tile" : "room-wood",
                    selected ? "selected" : ""
                  ].filter(Boolean).join(" ")}
                  points={outline.map((point) => `${point.x},${point.y}`).join(" ")}
                  strokeWidth={1.5}
                />
                {selected && outline.length >= 3 && (
                  // 选中反馈只在房间内部显示内缩高亮环，不碰墙带。
                  <g clipPath={`url(#room-clip-${room.id})`} pointerEvents="none">
                    <polygon
                      className="room-selected-ring"
                      points={outline.map((point) => `${point.x},${point.y}`).join(" ")}
                    />
                  </g>
                )}
                <defs>
                  <clipPath id={`room-clip-${room.id}`}>
                    <polygon points={outline.map((point) => `${point.x},${point.y}`).join(" ")} />
                  </clipPath>
                </defs>
                {editable && selected && rectangle && (["nw", "ne", "sw", "se"] as const).map((handle) => {
                  const x = handle.includes("w") ? room.x : room.x + room.width;
                  const y = handle.includes("n") ? room.y : room.y + room.height;
                  return (
                    <g key={handle}>
                      <rect
                        className="room-handle-hit"
                        x={x - 13}
                        y={y - 13}
                        width={26}
                        height={26}
                        rx={6}
                        style={{ cursor: handle === "nw" || handle === "se" ? "nwse-resize" : "nesw-resize" }}
                        onPointerDown={(event) => onRoomHandlePointerDown(event, room, handle)}
                      />
                      <rect
                        className="room-handle"
                        x={x - 5}
                        y={y - 5}
                        width={10}
                        height={10}
                        rx={2.5}
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
                {editable && (selected || mergeNodeIds.length > 0 || marquee !== null) && !rectangle && (() => {
                  // 顶点与墙节点一一对应；合并 / 框选按节点 ID 记录，可跨房间。
                  const nodeIds = roomWallNodeIds(room, planGraph);
                  return outline.map((vertex, vertexIndex) => {
                    const active = selectedVertex?.roomId === room.id && selectedVertex.index === vertexIndex;
                    const nodeId = nodeIds[vertexIndex] ?? null;
                    const mergeActive = nodeId !== null && mergeNodeIds.includes(nodeId);
                    const marqueeActive = nodeId !== null && (marquee?.hits.includes(nodeId) ?? false);
                    return (
                      <g key={`vertex-${vertexIndex}`}>
                        <circle
                          className="room-vertex-hit"
                          cx={vertex.x}
                          cy={vertex.y}
                          r={20}
                          onPointerDown={(event) => onVertexPointerDown(event, room, vertexIndex)}
                        />
                        <circle
                          className={[
                            "room-vertex",
                            active ? "selected" : "",
                            mergeActive ? "merge-selected" : "",
                            marqueeActive ? "marquee-selected" : ""
                          ].filter(Boolean).join(" ")}
                          cx={vertex.x}
                          cy={vertex.y}
                          r={active || mergeActive || marqueeActive ? 7 : 5}
                          pointerEvents="none"
                        />
                      </g>
                    );
                  });
                })()}
              </g>
            );
          })}
          <g className="plan-walls" pointerEvents="none">
            {planWalls.map((wall) => {
              const thickness = wallThicknessFor(wall.kind, exteriorWallPx);
              const spans = (openingsByWall.get(wall.id) ?? []).map((item) => ({
                u0: item.centerU - item.width / 2,
                u1: item.centerU + item.width / 2
              }));
              // 墙带只用同一个 .plan-wall 样式：外墙、共享墙、选中房间都吃同一条填充与描边。
              return (
                <g key={wall.id}>
                  {solidSpans(wall.length, spans).map((span, index) => (
                    <polygon
                      key={`${wall.id}-${index}`}
                      className="plan-wall"
                      // 两端各外扩半个墙厚：阳角收口、T 型接处闭合，不留缺口。
                      points={wallQuad(wall, thickness, span, true).map((point) => `${point.x},${point.y}`).join(" ")}
                    />
                  ))}
                  {(openingsByWall.get(wall.id) ?? []).map((item) => {
                    if (item.kind === "door") {
                      const glyph = doorGeometry(
                        wall,
                        item.centerU,
                        item.width,
                        thickness,
                        item.opening.hinge === "end" ? "end" : "start",
                        item.opening.swing === "out" ? "out" : "in"
                      );
                      return (
                        <g
                          key={item.id}
                          className={`plan-door${selectedOpeningId === item.id ? " selected" : ""}`}
                        >
                          {glyph.jambs.map((line, index) => (
                            <line key={`jamb-${index}`} className="plan-door-jamb" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
                          ))}
                          <path className="plan-door-arc" d={glyph.arc} />
                          <line className="plan-door-leaf" x1={glyph.leaf.x1} y1={glyph.leaf.y1} x2={glyph.leaf.x2} y2={glyph.leaf.y2} />
                        </g>
                      );
                    }
                    const glyph = windowGeometry(wall, item.centerU, item.width, thickness);
                    return (
                      <g key={item.id} className={`plan-window${selectedOpeningId === item.id ? " selected" : ""}`}>
                        {glyph.glazing.map((line, index) => (
                          <line key={`glass-${index}`} className="plan-window-glazing" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
                        ))}
                        {glyph.jambs.map((line, index) => (
                          <line key={`frame-${index}`} className="plan-window-jamb" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
                        ))}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
          {(layout.furniture ?? []).map((item) => {
            const px = furniturePixels(item, mpp);
            const selectedItem = selectedFurnitureId === item.id;
            return (
              <g
                key={item.id}
                className={selectedItem ? "plan-furniture selected" : "plan-furniture"}
                transform={`translate(${item.x} ${item.y}) rotate(${item.rotation})`}
                onPointerDown={isAdmin && !calibrating
                  ? (event) => onFurniturePointerDown(event, item)
                  : undefined}
              >
                <title>{furnitureLabel(item)}</title>
                <rect
                  className="furniture-base"
                  x={-px.width / 2}
                  y={-px.depth / 2}
                  width={px.width}
                  height={px.depth}
                  rx={Math.min(px.width, px.depth) * 0.12}
                  fill={furnitureColor(item)}
                />
                {furnitureGlyph(item.kind, px.width, px.depth).map((glyph, index) => {
                  if (glyph.type === "rect") {
                    return (
                      <rect
                        key={`${item.id}-glyph-${index}`}
                        className={glyph.className}
                        x={glyph.x}
                        y={glyph.y}
                        width={glyph.width}
                        height={glyph.height}
                        rx={glyph.rx}
                      />
                    );
                  }
                  if (glyph.type === "circle") {
                    return (
                      <circle
                        key={`${item.id}-glyph-${index}`}
                        className={glyph.className}
                        cx={glyph.cx}
                        cy={glyph.cy}
                        r={glyph.r}
                      />
                    );
                  }
                  return (
                    <line
                      key={`${item.id}-glyph-${index}`}
                      className={glyph.className}
                      x1={glyph.x1}
                      y1={glyph.y1}
                      x2={glyph.x2}
                      y2={glyph.y2}
                    />
                  );
                })}
                {selectedItem && (
                  <rect
                    className="furniture-selection"
                    x={-px.width / 2 - 4}
                    y={-px.depth / 2 - 4}
                    width={px.width + 8}
                    height={px.depth + 8}
                    rx={Math.min(px.width, px.depth) * 0.12 + 2}
                  />
                )}
              </g>
            );
          })}
          {layout.devices.map((device) => (
            <g
              key={device.entityId}
              className={selected === device.entityId ? "device-pin active" : "device-pin"}
              onPointerDown={(event) => onDevicePointerDown(event, device.entityId)}
            >
              <title>{entities.find((entity) => entity.id === device.entityId)?.name ?? device.entityId}</title>
              <circle className="device-halo" cx={device.x} cy={device.y} r="15" />
              <circle className="device-core" cx={device.x} cy={device.y} r="7" />
              <text className="device-label" x={device.x + 12} y={device.y + 4}>
                {entities.find((entity) => entity.id === device.entityId)?.name ?? device.entityId}
              </text>
            </g>
          ))}
          <g className="plan-labels" pointerEvents="none">
            {layout.rooms.map((room) => {
              const label = roomLabelPoint(room);
              const area = roomAreaSquareMeters(room, mpp);
              const dims = roomDimensionLabel(room, mpp);
              const rows = [dims, area !== null ? `${area.toFixed(1)} m²` : null].filter(Boolean) as string[];
              // 房间中心正好站着设备或家具时把标注上移，避免名字被压住。
              const crowded = layout.devices.some((device) => Math.hypot(device.x - label.x, device.y - label.y) < 34)
                || (layout.furniture ?? []).some((item) => Math.hypot(item.x - label.x, item.y - label.y) < 56);
              const labelY = crowded ? label.y - 24 : label.y;
              return (
                <g key={room.id}>
                  <text x={label.x} y={labelY} className="room-label" textAnchor="middle" dominantBaseline="middle">
                    {room.name}
                  </text>
                  {rows.map((text, row) => (
                    <text
                      key={text}
                      x={label.x}
                      y={labelY + 18 + row * 15}
                      className={row === 0 && dims ? "room-dims" : "room-area"}
                      textAnchor="middle"
                    >
                      {text}
                    </text>
                  ))}
                </g>
              );
            })}
          </g>
          {isAdmin && openingTool !== "none" && planWalls.map((wall) => (
            <line
              key={`hit-${wall.id}`}
              className="wall-hit"
              x1={wall.a.x}
              y1={wall.a.y}
              x2={wall.b.x}
              y2={wall.b.y}
              onPointerDown={onWallHitPointerDown}
            />
          ))}
          {openingSet.resolved.map(({ opening, wall, distance, width }) => {
            const half = Math.min(width, wall.length) / 2;
            const start = wallPoint(wall, Math.max(0, distance - half));
            const end = wallPoint(wall, Math.min(wall.length, distance + half));
            return (
              <line
                key={`opening-hit-${opening.id}`}
                className="plan-opening-hit"
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                onPointerDown={(event) => onOpeningPointerDown(event, opening, wall)}
              />
            );
          })}
          {openingSet.unattached.map((opening) => (
            <g
              key={opening.id}
              className={`opening-unattached${selectedOpeningId === opening.id ? " selected" : ""}`}
              onPointerDown={(event) => {
                event.stopPropagation();
                setSelectedOpeningId(opening.id);
              }}
            >
              <circle cx={opening.anchor.x} cy={opening.anchor.y} r={11} />
              <text x={opening.anchor.x + 15} y={opening.anchor.y + 4}>
                未挂载{opening.kind === "door" ? "门" : "窗"}
              </text>
            </g>
          ))}
          {layout.calibration && (
            <g pointerEvents="none">
              <line
                className="calibration-line"
                x1={layout.calibration.start.x}
                y1={layout.calibration.start.y}
                x2={layout.calibration.end.x}
                y2={layout.calibration.end.y}
              />
              <circle className="calibration-endpoint" cx={layout.calibration.start.x} cy={layout.calibration.start.y} r="8" />
              <circle className="calibration-endpoint" cx={layout.calibration.end.x} cy={layout.calibration.end.y} r="8" />
              <text
                className="calibration-label"
                x={(layout.calibration.start.x + layout.calibration.end.x) / 2 + 12}
                y={(layout.calibration.start.y + layout.calibration.end.y) / 2 - 12}
              >
                {layout.calibration.lengthM} m
              </text>
            </g>
          )}
          {calibrating && calibrationPoints.length > 0 && (
            <circle
              className="calibration-endpoint"
              cx={calibrationPoints[0].x}
              cy={calibrationPoints[0].y}
              r="8"
              pointerEvents="none"
            />
          )}
          {scaleBar && (
            <g className="plan-scale" pointerEvents="none" transform={`translate(30 ${layout.height - 24})`}>
              <line x1={0} y1={0} x2={scaleBar.px} y2={0} />
              <line x1={0} y1={-5} x2={0} y2={5} />
              <line x1={scaleBar.px} y1={-5} x2={scaleBar.px} y2={5} />
              <text x={scaleBar.px / 2} y={-9} textAnchor="middle">{scaleBar.label}</text>
            </g>
          )}
          {dimensions.map((dimension, index) => {
            const dx = dimension.to.x - dimension.from.x;
            const dy = dimension.to.y - dimension.from.y;
            const length = Math.hypot(dx, dy) || 1;
            const nx = (-dy / length) * 7;
            const ny = (dx / length) * 7;
            const textAngle = dimension.angleDeg > 90 && dimension.angleDeg < 270
              ? dimension.angleDeg - 180
              : dimension.angleDeg;
            const tx = dimension.mid.x + nx * 1.5;
            const ty = dimension.mid.y + ny * 1.5;
            return (
              <g key={`dimension-${dimension.wallId}-${index}`} className="plan-dimension" pointerEvents="none">
                <line
                  className="plan-dimension-line"
                  x1={dimension.from.x}
                  y1={dimension.from.y}
                  x2={dimension.to.x}
                  y2={dimension.to.y}
                />
                <line
                  className="plan-dimension-tick"
                  x1={dimension.from.x - nx}
                  y1={dimension.from.y - ny}
                  x2={dimension.from.x + nx}
                  y2={dimension.from.y + ny}
                />
                <line
                  className="plan-dimension-tick"
                  x1={dimension.to.x - nx}
                  y1={dimension.to.y - ny}
                  x2={dimension.to.x + nx}
                  y2={dimension.to.y + ny}
                />
                <text
                  className="plan-dimension-label"
                  x={tx}
                  y={ty}
                  textAnchor="middle"
                  transform={`rotate(${textAngle} ${tx} ${ty})`}
                >
                  {dimension.label}
                </text>
              </g>
            );
          })}
          {snapHint && pointerAt && (
            <g
              className="plan-snap-readout"
              pointerEvents="none"
              transform={`translate(${pointerAt.x + 16} ${pointerAt.y - 18})`}
            >
              <rect x={0} y={-18} width={Math.max(120, snapHint.length * 8.5)} height={26} rx={8} />
              <text x={10} y={0}>{snapHint}</text>
            </g>
          )}
          {drawing && (
            <g className="plan-draft" pointerEvents="none">
              {draftPreview.length >= 2 && (
                <polyline
                  className={draftIssue ? "draft-line invalid" : "draft-line"}
                  points={draftPreview.map((point) => `${point.x},${point.y}`).join(" ")}
                />
              )}
              {draftPoints.length >= 3 && draftPoints[0] && draftCursor && (
                <line
                  className="draft-closing"
                  x1={draftCursor.x}
                  y1={draftCursor.y}
                  x2={draftPoints[0].x}
                  y2={draftPoints[0].y}
                />
              )}
              {draftSegments.map((segment, index) => (
                <text
                  key={`draft-length-${index}`}
                  className="draft-length"
                  x={(segment.from.x + segment.to.x) / 2}
                  y={(segment.from.y + segment.to.y) / 2 - 7}
                  textAnchor="middle"
                >
                  {segment.label}
                </text>
              ))}
              {draftPoints.map((point, index) => (
                <circle
                  key={`draft-node-${index}`}
                  className={index === 0 ? "draft-node start" : "draft-node"}
                  cx={point.x}
                  cy={point.y}
                  r={index === 0 ? 7 : 4}
                />
              ))}
              {draftCursor && <circle className="draft-cursor" cx={draftCursor.x} cy={draftCursor.y} r={5} />}
              {draftIssue && draftCursor && (
                <g transform={`translate(${draftCursor.x + 16} ${draftCursor.y + 24})`}>
                  <rect x={0} y={-18} width={Math.max(180, draftIssue.length * 9)} height={26} rx={8} />
                  <text x={10} y={0}>{draftIssue}</text>
                </g>
              )}
            </g>
          )}
          {marquee && marquee.moved && (() => {
            const box = marqueeBoxFromPoints(marquee.start, marquee.current);
            return (
              <g className="plan-marquee" pointerEvents="none">
                <rect x={box.x} y={box.y} width={box.width} height={box.height} />
                <text x={box.x + 8} y={box.y + 16}>{marquee.hits.length} 个顶点</text>
              </g>
            );
          })()}
          {insertMode && insertPreview && (() => {
            const room = layout.rooms.find((item) => item.id === insertPreview.roomId);
            const points = room && Array.isArray(room.points) && room.points.length >= 3 ? room.points : null;
            if (!points) {
              return null;
            }
            const start = points[insertPreview.edgeIndex];
            const end = points[(insertPreview.edgeIndex + 1) % points.length];
            return (
              <g className="plan-insert-preview" pointerEvents="none">
                <line className="insert-edge" x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
                <circle className="insert-halo" cx={insertPreview.point.x} cy={insertPreview.point.y} r={12} />
                <circle
                  className={insertPreview.valid ? "insert-point" : "insert-point invalid"}
                  cx={insertPreview.point.x}
                  cy={insertPreview.point.y}
                  r={5}
                />
                <text className="insert-label" x={insertPreview.point.x + 14} y={insertPreview.point.y - 14}>
                  {insertPreview.message}
                </text>
              </g>
            );
          })()}
          {mergePreview && (
            <g className="plan-merge-preview" pointerEvents="none">
              {mergeNodes.map((node) => (
                <line
                  key={`merge-link-${node.id}`}
                  className="merge-target-link"
                  x1={node.x}
                  y1={node.y}
                  x2={mergePreview.x}
                  y2={mergePreview.y}
                />
              ))}
              <circle className="merge-target-ring" cx={mergePreview.x} cy={mergePreview.y} r={16} />
              <line className="merge-target-cross" x1={mergePreview.x - 24} y1={mergePreview.y} x2={mergePreview.x + 24} y2={mergePreview.y} />
              <line className="merge-target-cross" x1={mergePreview.x} y1={mergePreview.y - 24} x2={mergePreview.x} y2={mergePreview.y + 24} />
              <text className="merge-target-label" x={mergePreview.x + 22} y={mergePreview.y - 18}>
                合并到 ({mergePreview.x}, {mergePreview.y})
              </text>
            </g>
          )}
        </svg>
        )}
      </div>
      <aside className="plan-rail">
        {viewMode === "2d" && <Plan3DPreview layout={layout} />}
        {viewMode === "2d" && isAdmin && (
          <section className="plan-library" aria-label="家具库">
            <header className="plan-rail-head">
              <span className="panel-group-label">家具库</span>
              <span className="muted small">拖入平面图 / 点击添加</span>
            </header>
            {(["休息", "起居", "餐厨", "收纳", "影音", "点缀", "设备"] as const).map((group) => {
              const entries = FURNITURE_CATALOG.filter((entry) => entry.group === group);
              if (entries.length === 0) {
                return null;
              }
              return (
                <div key={group} className="furniture-group">
                  <span className="panel-group-label">{group}</span>
                  <div className="furniture-grid">
                    {entries.map((entry) => (
                      <button
                        key={entry.kind}
                        type="button"
                        className="furniture-card"
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData("application/x-homepivot-furniture", entry.kind);
                          event.dataTransfer.effectAllowed = "copy";
                        }}
                        onClick={() => addFurnitureAtCenter(entry.kind)}
                        title={`${entry.label} · 默认 ${entry.widthM}×${entry.depthM} 米，拖入平面图或点击添加到中心`}
                      >
                        <span className="furniture-swatch" style={{ background: entry.color }} aria-hidden="true" />
                        <span className="furniture-card-label">{entry.label}</span>
                        <span className="furniture-card-size">{entry.widthM}×{entry.depthM} m</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        )}
        <section className="plan-inspector" aria-label="属性检查器">
          <header className="plan-rail-head">
            <span className="panel-group-label">属性检查器</span>
            <span className="muted small">
              {selectedFurniture ? "家具" : selectedOpening ? "门窗" : selectedRoom ? "房间" : selectedDevice ? "设备" : "未选中"}
            </span>
          </header>

          {selectedFurniture && (
            <div className="inspector-body">
              <div className="inspector-title">
                <strong>{furnitureCatalogEntry(selectedFurniture.kind).label}</strong>
                <span className="chip chip-muted">{furnitureLabel(selectedFurniture)}</span>
              </div>
              <div className="inspector-grid">
                <label className="inspector-field">
                  <span>宽度（米）</span>
                  <input
                    type="number"
                    min="0.2"
                    max="6"
                    step="0.05"
                    value={selectedFurniture.widthM}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateFurniture(selectedFurniture.id, {
                      widthM: Math.min(6, Math.max(0.2, Number(event.target.value) || 0.2))
                    })}
                  />
                </label>
                <label className="inspector-field">
                  <span>进深（米）</span>
                  <input
                    type="number"
                    min="0.2"
                    max="6"
                    step="0.05"
                    value={selectedFurniture.depthM}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateFurniture(selectedFurniture.id, {
                      depthM: Math.min(6, Math.max(0.2, Number(event.target.value) || 0.2))
                    })}
                  />
                </label>
                <label className="inspector-field wide">
                  <span>朝向</span>
                  <input
                    type="range"
                    min="0"
                    max="359"
                    step="1"
                    value={Math.round(selectedFurniture.rotation)}
                    disabled={!isAdmin}
                    onPointerDown={recordHistory}
                    onChange={(event) => updateFurniture(selectedFurniture.id, { rotation: Number(event.target.value) })}
                  />
                  <em className="range-value">{Math.round(selectedFurniture.rotation)}°</em>
                </label>
                <label className="inspector-field">
                  <span>颜色</span>
                  <input
                    type="color"
                    value={furnitureColor(selectedFurniture)}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateFurniture(selectedFurniture.id, { color: event.target.value })}
                  />
                  {isAdmin && (
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        recordHistory();
                        updateFurniture(selectedFurniture.id, { color: null });
                      }}
                    >
                      默认色
                    </button>
                  )}
                </label>
              </div>
              <p className="inspector-meta">
                落点 X {Math.round(selectedFurniture.x)} · Y {Math.round(selectedFurniture.y)} 像素
                {mpp ? ` · 约 ${(selectedFurniture.widthM * selectedFurniture.depthM).toFixed(2)} m²` : ""}
              </p>
              {isAdmin && (
                <div className="inspector-actions">
                  <button type="button" className="btn ghost small" onClick={() => rotateSelectedFurniture(-15)}>左转 15°</button>
                  <button type="button" className="btn ghost small" onClick={() => rotateSelectedFurniture(15)}>右转 15°</button>
                  <button type="button" className="btn ghost small danger" onClick={deleteSelectedFurniture}>删除家具</button>
                </div>
              )}
            </div>
          )}

          {!selectedFurniture && selectedOpening && (
            <div className="inspector-body">
              <div className="inspector-title">
                <strong>{selectedOpening.kind === "door" ? "门" : "窗"}</strong>
                <span className="chip chip-muted">
                  {selectedOpening.widthM.toFixed(2)} × {selectedOpening.heightM.toFixed(2)} m
                </span>
              </div>
              <div className="inspector-grid">
                <label className="inspector-field">
                  <span>类型</span>
                  <select
                    value={selectedOpening.kind}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => {
                      const kind = event.target.value === "door" ? "door" : "window";
                      updateOpening(selectedOpening.id, kind === "door"
                        ? { kind, sillM: 0, heightM: Math.max(1.6, selectedOpening.heightM) }
                        : { kind, sillM: 0.9, heightM: Math.min(2.4, selectedOpening.heightM) });
                    }}
                  >
                    <option value="door">门</option>
                    <option value="window">窗</option>
                  </select>
                </label>
                <label className="inspector-field">
                  <span>宽（米）</span>
                  <input
                    type="number"
                    min="0.3"
                    max="6"
                    step="0.05"
                    value={selectedOpening.widthM}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateOpening(selectedOpening.id, {
                      widthM: Math.min(6, Math.max(0.3, Number(event.target.value) || 0.3))
                    })}
                  />
                </label>
                <label className="inspector-field">
                  <span>高（米）</span>
                  <input
                    type="number"
                    min="0.3"
                    max="4"
                    step="0.05"
                    value={selectedOpening.heightM}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateOpening(selectedOpening.id, {
                      heightM: Math.min(4, Math.max(0.3, Number(event.target.value) || 0.3))
                    })}
                  />
                </label>
                {selectedOpening.kind === "window" && (
                  <label className="inspector-field">
                    <span>窗台高（米）</span>
                    <input
                      type="number"
                      min="0"
                      max="3"
                      step="0.05"
                      value={selectedOpening.sillM}
                      disabled={!isAdmin}
                      onFocus={recordHistory}
                      onChange={(event) => updateOpening(selectedOpening.id, {
                        sillM: Math.min(3, Math.max(0, Number(event.target.value) || 0))
                      })}
                    />
                  </label>
                )}
                {selectedOpening.kind === "door" && (
                  <>
                    <label className="inspector-field">
                      <span>铰链</span>
                      <select
                        value={selectedOpening.hinge === "end" ? "end" : "start"}
                        disabled={!isAdmin}
                        onFocus={recordHistory}
                        onChange={(event) => updateOpening(selectedOpening.id, {
                          hinge: event.target.value === "end" ? "end" : "start"
                        })}
                      >
                        <option value="start">墙起点侧</option>
                        <option value="end">墙终点侧</option>
                      </select>
                    </label>
                    <label className="inspector-field">
                      <span>开向</span>
                      <select
                        value={selectedOpening.swing === "out" ? "out" : "in"}
                        disabled={!isAdmin}
                        onFocus={recordHistory}
                        onChange={(event) => updateOpening(selectedOpening.id, {
                          swing: event.target.value === "out" ? "out" : "in"
                        })}
                      >
                        <option value="in">内开</option>
                        <option value="out">外开</option>
                      </select>
                    </label>
                  </>
                )}
              </div>
              <p className="inspector-meta">
                所属墙 {selectedOpening.wallId.slice(0, 24)}
                {mpp ? ` · 沿墙 ${(selectedOpening.t * 100).toFixed(0)}%` : ""}
              </p>
              {isAdmin && (
                <div className="inspector-actions">
                  <button type="button" className="btn ghost small danger" onClick={deleteSelectedOpening}>删除门窗</button>
                </div>
              )}
            </div>
          )}

          {!selectedFurniture && !selectedOpening && selectedRoom && (
            <div className="inspector-body">
              <div className="inspector-title">
                <strong>{selectedRoom.name}</strong>
                <span className="chip chip-muted">
                  {roomAreaSquareMeters(selectedRoom, mpp) !== null
                    ? `${(roomAreaSquareMeters(selectedRoom, mpp) as number).toFixed(1)} m²`
                    : "未标定"}
                </span>
              </div>
              <div className="inspector-grid">
                <label className="inspector-field wide">
                  <span>房间名</span>
                  <input
                    className="room-name-input"
                    value={selectedRoom.name}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateRoom(selectedRoom.id, { name: event.target.value })}
                  />
                </label>
                {(!Array.isArray(selectedRoom.points) || selectedRoom.points.length === 0) ? (
                  <>
                    <label className="inspector-field">
                      <span>宽（{roomUnitLabel}）</span>
                      <input
                        type="number"
                        min="20"
                        step={mpp ? 0.1 : 10}
                        value={Math.round(selectedRoom.width * roomUnitFactor * 10) / 10}
                        disabled={!isAdmin}
                        onFocus={recordHistory}
                        onChange={(event) => updateRoom(selectedRoom.id, {
                          width: Math.min(layout.width, Math.max(20, (Number(event.target.value) || 0) / roomUnitFactor))
                        })}
                      />
                    </label>
                    <label className="inspector-field">
                      <span>深（{roomUnitLabel}）</span>
                      <input
                        type="number"
                        min="20"
                        step={mpp ? 0.1 : 10}
                        value={Math.round(selectedRoom.height * roomUnitFactor * 10) / 10}
                        disabled={!isAdmin}
                        onFocus={recordHistory}
                        onChange={(event) => updateRoom(selectedRoom.id, {
                          height: Math.min(layout.height, Math.max(20, (Number(event.target.value) || 0) / roomUnitFactor))
                        })}
                      />
                    </label>
                  </>
                ) : (
                  <p className="inspector-meta wide">自由形状 · {selectedRoom.points.length} 个顶点，拖动顶点调整形状</p>
                )}
                {mpp && (
                  <p className="inspector-meta wide">
                    {roomDimensionLabel(selectedRoom, mpp) ?? "多边形无统一宽深"}
                  </p>
                )}
              </div>
              {isAdmin && (
                <div className="inspector-actions">
                  {selectedRooms.length >= 2 && (
                    <button type="button" className="btn ghost small" onClick={mergeSelectedRooms}>
                      合并选中 {selectedRooms.length} 个
                    </button>
                  )}
                  <button type="button" className="btn ghost small danger" onClick={removeSelectedRooms}>删除房间</button>
                </div>
              )}
            </div>
          )}

          {!selectedFurniture && !selectedOpening && !selectedRoom && selectedDevice && (
            <div className="inspector-body">
              <div className="inspector-title">
                <strong>{entities.find((entity) => entity.id === selectedDevice.entityId)?.name ?? selectedDevice.entityId}</strong>
                <span className="chip chip-muted">设备落点</span>
                <span className="chip chip-muted">{sourceLabel(selectedDeviceEntity?.source)}</span>
              </div>
              <div className="inspector-grid">
                <label className="inspector-field">
                  <span>X（像素）</span>
                  <input
                    type="number"
                    min="0"
                    max={layout.width}
                    value={Math.round(selectedDevice.x)}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateDevice(selectedDevice.entityId, {
                      x: Math.min(layout.width, Math.max(0, Number(event.target.value) || 0))
                    })}
                  />
                </label>
                <label className="inspector-field">
                  <span>Y（像素）</span>
                  <input
                    type="number"
                    min="0"
                    max={layout.height}
                    value={Math.round(selectedDevice.y)}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateDevice(selectedDevice.entityId, {
                      y: Math.min(layout.height, Math.max(0, Number(event.target.value) || 0))
                    })}
                  />
                </label>
                <label className="inspector-field wide">
                  <span>3D 模型</span>
                  <select
                    value={selectedDevice.model ?? ""}
                    disabled={!isAdmin}
                    onFocus={recordHistory}
                    onChange={(event) => updateDevice(selectedDevice.entityId, {
                      model: isDeviceModelId(event.target.value) ? event.target.value : null
                    })}
                  >
                    <option value="">
                      {selectedDeviceAutoModel
                        ? `自动 · ${deviceModelSpec(selectedDeviceAutoModel).label}`
                        : "自动 · 通用节点"}
                    </option>
                    {DEVICE_MODEL_SPECS.map((spec) => (
                      <option key={spec.id} value={spec.id}>{spec.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="inspector-meta">
                {selectedDevice.entityId}
                {selectedDeviceAutoModel
                  ? ` · 按实体类型默认 ${deviceModelSpec(selectedDeviceAutoModel).label}`
                  : " · 按实体类型默认通用节点"}
              </p>
              {isAdmin && (
                <div className="inspector-actions">
                  <button type="button" className="btn ghost small danger" onClick={() => removeDevice(selectedDevice.entityId)}>
                    移除设备点
                  </button>
                </div>
              )}
            </div>
          )}

          {!selectedFurniture && !selectedOpening && !selectedRoom && !selectedDevice && (
            <p className="muted small">
              在平面图或 3D 视图中选择房间、门窗、家具或设备，这里会显示可编辑属性。
            </p>
          )}
        </section>
      </aside>
      </div>
    </div>
  );
}
