import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Entity, FloorLayout, LayoutCalibration, LayoutOpening, LayoutPoint, LayoutRoom, RuleCondition } from "@homepivot/shared";
import {
  createLayoutCalibration,
  isSimplePolygon,
  normalizePolygon,
  roomBounds
} from "@homepivot/shared";
import { actionDescriptor } from "@homepivot/ha-client";

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")): string {
  const derived = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) {
    return false;
  }
  const actual = scryptSync(password, salt, 32);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && timingSafeEqual(actual, expectedBuffer);
}

export function newToken(): string {
  return randomBytes(32).toString("hex");
}

export function conditionMatches(entity: Entity | null, condition: RuleCondition): boolean {
  // 规则条件只对 condition.entityId 指定的实体生效：
  // 其他实体发生状态变化时，即使状态值恰好相同，也不能触发该规则。
  if (!entity || entity.id !== condition.entityId) {
    return false;
  }
  const left = Number(entity.state);
  const right = Number(condition.value);
  if (!Number.isNaN(left) && !Number.isNaN(right)) {
    switch (condition.operator) {
      case "eq": return left === right;
      case "neq": return left !== right;
      case "gt": return left > right;
      case "lt": return left < right;
    }
  }
  switch (condition.operator) {
    case "eq": return entity.state === String(condition.value);
    case "neq": return entity.state !== String(condition.value);
    default: return false;
  }
}

function attributeMatches(actual: unknown, expected: unknown): boolean {
  if (typeof expected === "number") {
    const numeric = typeof actual === "number" ? actual : Number(actual);
    return Number.isFinite(numeric) && Math.abs(numeric - expected) <= 0.05;
  }
  if (typeof expected === "boolean") {
    return actual === expected;
  }
  return String(actual) === String(expected);
}

export function readBackMatches(entity: Entity, action: string, params: Record<string, unknown>): boolean {
  const descriptor = actionDescriptor(action);
  if (!descriptor) {
    return false;
  }
  const expected = descriptor.expected(params);
  if (expected.state && entity.state !== expected.state) {
    return false;
  }
  if (expected.attributes) {
    for (const [key, value] of Object.entries(expected.attributes)) {
      if (!attributeMatches(entity.attributes[key], value)) {
        return false;
      }
    }
  }
  return true;
}

function clampNumber(input: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, numeric));
}

/**
 * 校验比例标定输入，并强制用两点距离重算米/像素。
 * 客户端提交的 metersPerPixel 不作为可信值，避免手改备份或请求体造成面积失真。
 */
export function validateCalibration(input: unknown): LayoutCalibration | null {
  if (input === null || input === undefined) {
    return null;
  }
  const value = input as Partial<LayoutCalibration>;
  if (!value.start || !value.end) {
    throw new Error("比例标定缺少端点");
  }
  try {
    return createLayoutCalibration(value.start, value.end, Number(value.lengthM));
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "比例标定数据无效");
  }
}

const MAX_ROOM_VERTICES = 256;
const MAX_OPENINGS = 200;
const BOUNDS_EPSILON = 1e-6;

function ensureInsideCanvas(
  bounds: { x: number; y: number; width: number; height: number },
  canvasWidth: number,
  canvasHeight: number
): void {
  if (
    bounds.x < -BOUNDS_EPSILON
    || bounds.y < -BOUNDS_EPSILON
    || bounds.x + bounds.width > canvasWidth + BOUNDS_EPSILON
    || bounds.y + bounds.height > canvasHeight + BOUNDS_EPSILON
  ) {
    throw new Error("房间超出画布范围");
  }
}

function validateRoom(input: unknown, canvasWidth: number, canvasHeight: number): LayoutRoom {
  if (typeof input !== "object" || input === null) {
    throw new Error("房间数据无效");
  }
  const room = input as Record<string, unknown>;
  const id = typeof room.id === "string" ? room.id.trim() : "";
  const name = typeof room.name === "string" ? room.name.trim() : "";
  if (!id || !name) {
    throw new Error("房间缺少 ID 或名称");
  }

  const rawPoints = room.points;
  if (rawPoints !== undefined && rawPoints !== null && !Array.isArray(rawPoints)) {
    throw new Error("房间顶点数据无效");
  }

  if (Array.isArray(rawPoints) && rawPoints.length > 0) {
    if (rawPoints.length < 3) {
      throw new Error("房间多边形至少需要 3 个顶点");
    }
    if (rawPoints.length > MAX_ROOM_VERTICES) {
      throw new Error(`房间多边形顶点不能超过 ${MAX_ROOM_VERTICES} 个`);
    }
    const points: LayoutPoint[] = rawPoints.map((point) => {
      if (typeof point !== "object" || point === null) {
        throw new Error("房间顶点坐标无效");
      }
      const value = point as Record<string, unknown>;
      const x = Number(value.x);
      const y = Number(value.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error("房间顶点坐标必须是有限数值");
      }
      return { x, y };
    });
    let normalized: LayoutPoint[];
    try {
      normalized = normalizePolygon(points);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "房间多边形数据无效");
    }
    if (normalized.length < 3) {
      throw new Error("房间多边形至少需要 3 个有效顶点");
    }
    if (!isSimplePolygon(normalized)) {
      throw new Error("房间多边形不能自交，且面积必须大于 0");
    }
    const bounds = roomBounds({ x: 0, y: 0, width: 0, height: 0, points: normalized });
    if (bounds.width <= 0 || bounds.height <= 0) {
      throw new Error("房间多边形面积必须大于 0");
    }
    ensureInsideCanvas(bounds, canvasWidth, canvasHeight);
    // 外接框一律由服务端按顶点重算，客户端提交的 x/y/width/height 不可信。
    return {
      id,
      name,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      points: normalized
    };
  }

  const x = Number(room.x);
  const y = Number(room.y);
  const width = Number(room.width);
  const height = Number(room.height);
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new Error("房间数据无效");
  }
  if (width <= 0 || height <= 0) {
    throw new Error("房间面积必须大于 0");
  }
  ensureInsideCanvas({ x, y, width, height }, canvasWidth, canvasHeight);
  return { id, name, x, y, width, height };
}

export function validateLayout(input: unknown): FloorLayout {
  const value = input as Partial<FloorLayout>;
  if (!value.name || typeof value.name !== "string") {
    throw new Error("布局名称不能为空");
  }
  if (!Number.isFinite(value.width) || !Number.isFinite(value.height) || (value.width ?? 0) <= 0 || (value.height ?? 0) <= 0) {
    throw new Error("布局尺寸必须为正数");
  }
  const rooms = Array.isArray(value.rooms)
    ? value.rooms.map((room) => validateRoom(room, value.width as number, value.height as number))
    : [];
  const devices = Array.isArray(value.devices) ? value.devices : [];
  for (const device of devices) {
    if (!device.entityId || !Number.isFinite(device.x) || !Number.isFinite(device.y)) {
      throw new Error("设备落点数据无效");
    }
  }
  const calibration = validateCalibration(value.calibration);
  const legacyScale = Number.isFinite(value.scale) && (value.scale as number) > 0 ? (value.scale as number) : null;
  const openings = validateOpenings(value.openings);
  const features = Array.isArray(value.features)
    ? [...new Set(value.features.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim().slice(0, 40)))].slice(0, 20)
    : [];
  return {
    id: value.id ?? "main",
    name: value.name,
    image: typeof value.image === "string" && value.image.trim() ? value.image.trim().slice(0, 128) : null,
    imageOpacity: clampNumber(value.imageOpacity, 0, 1, 0.85),
    imageX: clampNumber(value.imageX, -100000, 100000, 0),
    imageY: clampNumber(value.imageY, -100000, 100000, 0),
    imageScale: clampNumber(value.imageScale, 0.1, 5, 1),
    width: value.width as number,
    height: value.height as number,
    scale: calibration?.metersPerPixel ?? legacyScale,
    calibration,
    rooms,
    devices,
    openings,
    wallHeightM: clampNumber(value.wallHeightM, 1.8, 4.5, 2.7),
    wallThicknessM: clampNumber(value.wallThicknessM, 0.04, 0.6, 0.12),
    layoutFormat: Number.isFinite(value.layoutFormat) ? Math.max(1, Math.min(99, Math.round(value.layoutFormat as number))) : 1,
    features,
    updatedAt: new Date().toISOString()
  };
}

function validateOpenings(input: unknown): LayoutOpening[] {
  if (input === undefined || input === null) {
    return [];
  }
  if (!Array.isArray(input)) {
    throw new Error("门窗数据必须是数组");
  }
  if (input.length > MAX_OPENINGS) {
    throw new Error(`门窗数量不能超过 ${MAX_OPENINGS} 个`);
  }
  const seen = new Set<string>();
  return input.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw new Error("门窗数据无效");
    }
    const opening = item as Record<string, unknown>;
    const id = typeof opening.id === "string" ? opening.id.trim() : "";
    if (!id || id.length > 64) {
      throw new Error("门窗缺少有效 ID");
    }
    if (seen.has(id)) {
      throw new Error(`门窗 ID 重复：${id}`);
    }
    seen.add(id);
    const kind = opening.kind === "door" || opening.kind === "window" ? opening.kind : null;
    if (!kind) {
      throw new Error("门窗类型只能是 door 或 window");
    }
    const wallId = typeof opening.wallId === "string" ? opening.wallId.trim().slice(0, 128) : "";
    if (!wallId) {
      throw new Error("门窗缺少所属墙体");
    }
    const anchor = opening.anchor as Partial<LayoutPoint> | undefined;
    const anchorX = Number(anchor?.x);
    const anchorY = Number(anchor?.y);
    if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
      throw new Error("门窗定位点无效");
    }
    const t = clampNumber(opening.t, 0, 1, 0.5);
    const widthM = kind === "door"
      ? clampNumber(opening.widthM, 0.5, 3, 0.9)
      : clampNumber(opening.widthM, 0.3, 6, 1.2);
    const heightM = kind === "door"
      ? clampNumber(opening.heightM, 1.6, 3, 2.1)
      : clampNumber(opening.heightM, 0.3, 4, 1.2);
    const sillM = kind === "door" ? 0 : clampNumber(opening.sillM, 0, 3, 0.9);
    const hinge = kind === "door" && opening.hinge === "end" ? "end" : "start";
    const swing = opening.swing === "out" ? "out" : "in";
    return {
      id,
      kind,
      wallId,
      anchor: { x: anchorX, y: anchorY },
      t,
      widthM,
      heightM,
      sillM,
      hinge,
      swing,
      updatedAt: typeof opening.updatedAt === "string" && opening.updatedAt ? opening.updatedAt : new Date().toISOString()
    } satisfies LayoutOpening;
  });
}
