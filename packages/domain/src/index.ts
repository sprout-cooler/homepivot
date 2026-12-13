import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Entity, FloorLayout, LayoutCalibration, LayoutDevice, LayoutDeviceModel, LayoutFurniture, LayoutFurnitureKind, LayoutOpening, LayoutPoint, LayoutRoom, LayoutWallEdge, LayoutWallNode, LocationSettings, RuleCondition, RuleDefinition, RuleTimeTrigger } from "@homepivot/shared";
import {
  createLayoutCalibration,
  isSimplePolygon,
  normalizePolygon,
  roomBounds,
  syncRoomsWithWalls,
  validateLayoutWallGraph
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

/** 规则实际参与评估的条件列表，兼容旧版单条件与新多条件。 */
export function effectiveRuleConditions(
  rule: Pick<RuleDefinition, "condition" | "conditions" | "conditionGroups">
): RuleCondition[] {
  if (Array.isArray(rule.conditions) && rule.conditions.length > 0) {
    return rule.conditions;
  }
  if (Array.isArray(rule.conditionGroups) && rule.conditionGroups.length > 0) {
    return rule.conditionGroups.flatMap((group) => (Array.isArray(group.conditions) ? group.conditions : []));
  }
  return rule.condition && rule.condition.entityId ? [rule.condition] : [];
}

export const DEFAULT_LOCATION: LocationSettings = {
  latitude: 0,
  longitude: 0,
  timezone: "Asia/Shanghai"
};

export function isValidTimeZone(timeZone: string): boolean {
  if (typeof timeZone !== "string" || !timeZone.trim()) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/** 校验位置设置；经纬度越界或时区无效时抛错。 */
export function validateLocationSettings(input: unknown): LocationSettings {
  const value = (input ?? {}) as Partial<LocationSettings>;
  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);
  const timezone = typeof value.timezone === "string" ? value.timezone.trim() : "";
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error("纬度必须是 -90 到 90 之间的数字");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error("经度必须是 -180 到 180 之间的数字");
  }
  if (!isValidTimeZone(timezone)) {
    throw new Error("时区必须是有效的 IANA 时区名，例如 Asia/Shanghai");
  }
  return { latitude, longitude, timezone };
}

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** 按 IANA 时区读取一个时刻的年月日时分秒。 */
export function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).formatToParts(date);
  const read = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  // 某些运行时在午夜返回 24 时，统一归一到 0 时。
  const hour = read("hour") === 24 ? 0 : read("hour");
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour,
    minute: read("minute"),
    second: read("second")
  };
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** 把指定时区的本地时间换算为 UTC 时刻。 */
export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  // 用两次偏移修正夏令时切换边界。
  const firstOffset = timeZoneOffsetMs(new Date(guess), timeZone);
  const first = guess - firstOffset;
  const secondOffset = timeZoneOffsetMs(new Date(first), timeZone);
  return new Date(guess - secondOffset);
}

export function localDateKey(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function parseClockTime(value: string): { hour: number; minute: number } | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? "").trim());
  if (!match) {
    return null;
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** NOAA 简化算法：返回指定本地日期的日出/日落 UTC 小时（0–24），极昼/极夜返回 null。 */
function sunUtcHours(
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number,
  event: "sunrise" | "sunset"
): number | null {
  const rad = Math.PI / 180;
  const deg = (value: number): number => value / rad;
  const startOfYear = Date.UTC(year, 0, 1);
  const startOfDay = Date.UTC(year, month - 1, day);
  const dayOfYear = Math.floor((startOfDay - startOfYear) / 86_400_000) + 1;
  const lngHour = longitude / 15;
  // 日出用 6 时、日落用 18 时作为初始近似。
  const t = dayOfYear + (((event === "sunrise" ? 6 : 18) - lngHour) / 24);
  const meanAnomaly = 0.9856 * t - 3.289;
  let trueLongitude = meanAnomaly
    + 1.916 * Math.sin(meanAnomaly * rad)
    + 0.020 * Math.sin(2 * meanAnomaly * rad)
    + 282.634;
  trueLongitude = ((trueLongitude % 360) + 360) % 360;

  let rightAscension = deg(Math.atan(0.91764 * Math.tan(trueLongitude * rad)));
  rightAscension = ((rightAscension % 360) + 360) % 360;
  const longitudeQuadrant = Math.floor(trueLongitude / 90) * 90;
  const rightAscensionQuadrant = Math.floor(rightAscension / 90) * 90;
  rightAscension = (rightAscension + (longitudeQuadrant - rightAscensionQuadrant)) / 15;

  const sinDeclination = 0.39782 * Math.sin(trueLongitude * rad);
  const cosDeclination = Math.cos(Math.asin(sinDeclination));
  const cosHourAngle = (
    Math.cos(90.833 * rad) - sinDeclination * Math.sin(latitude * rad)
  ) / (cosDeclination * Math.cos(latitude * rad));
  if (cosHourAngle > 1 || cosHourAngle < -1) {
    return null;
  }
  let hourAngle = event === "sunrise"
    ? 360 - deg(Math.acos(cosHourAngle))
    : deg(Math.acos(cosHourAngle));
  hourAngle /= 15;
  const localMeanTime = hourAngle + rightAscension - 0.06571 * t - 6.622;
  const utc = localMeanTime - lngHour;
  return ((utc % 24) + 24) % 24;
}

/** 计算某个本地日期在指定位置的日出/日落时刻（UTC）。 */
export function computeSunInstant(
  date: Date,
  location: LocationSettings,
  event: "sunrise" | "sunset"
): Date | null {
  if (!isValidTimeZone(location.timezone)) {
    return null;
  }
  const parts = getZonedParts(date, location.timezone);
  const utcHours = sunUtcHours(parts.year, parts.month, parts.day, location.latitude, location.longitude, event);
  if (utcHours === null) {
    return null;
  }
  const startOfDayUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  // NOAA 结果对应 UTC 日期；跨时区时同一本地日期的日出可能落在 UTC 前一天。
  // 在前后一天里找出本地日期与目标一致的那个时刻。
  for (const dayOffset of [-1, 0, 1]) {
    const candidate = new Date(startOfDayUtc + dayOffset * 86_400_000 + Math.round(utcHours * 3_600_000));
    const local = getZonedParts(candidate, location.timezone);
    if (local.year === parts.year && local.month === parts.month && local.day === parts.day) {
      return candidate;
    }
  }
  return null;
}

/** 计算时间触发在 `now` 所属本地日期的目标时刻。 */
export function computeTimeTriggerInstant(
  trigger: RuleTimeTrigger,
  now: Date,
  location: LocationSettings
): Date | null {
  if (!trigger || !isValidTimeZone(location.timezone)) {
    return null;
  }
  if (trigger.kind === "clock") {
    const clock = parseClockTime(trigger.at);
    if (!clock) {
      return null;
    }
    const parts = getZonedParts(now, location.timezone);
    return zonedDateTimeToUtc(parts.year, parts.month, parts.day, clock.hour, clock.minute, location.timezone);
  }
  if (trigger.kind === "sun") {
    if (trigger.at !== "sunrise" && trigger.at !== "sunset") {
      return null;
    }
    const base = computeSunInstant(now, location, trigger.at);
    if (!base) {
      return null;
    }
    const offset = Number.isFinite(trigger.offsetMinutes) ? Number(trigger.offsetMinutes) : 0;
    return new Date(base.getTime() + offset * 60_000);
  }
  return null;
}

export const TIME_TRIGGER_FIRE_WINDOW_MS = 60 * 60 * 1000;

/**
 * 判断时间触发在当前时刻是否到期。
 * 允许 60 分钟补触发窗口，避免调度器短暂停摆后漏掉当天任务；
 * slot 由本地日期 + 触发配置组成，用于保证同一天只记录一次。
 */
export function timeTriggerDue(
  trigger: RuleTimeTrigger,
  now: Date,
  location: LocationSettings,
  windowMs = TIME_TRIGGER_FIRE_WINDOW_MS
): { due: boolean; target: Date | null; slot: string | null } {
  const target = computeTimeTriggerInstant(trigger, now, location);
  if (!target) {
    return { due: false, target: null, slot: null };
  }
  const slot = `${localDateKey(now, location.timezone)}|${trigger.kind}|${trigger.at}|${trigger.offsetMinutes ?? 0}`;
  const delta = now.getTime() - target.getTime();
  return { due: delta >= 0 && delta <= windowMs, target, slot };
}

/** 人类可读的时间触发描述，用于运行记录与界面。 */
export function describeTimeTrigger(trigger: RuleTimeTrigger): string {
  if (trigger.kind === "clock") {
    return `每天 ${trigger.at}`;
  }
  const event = trigger.at === "sunset" ? "日落" : "日出";
  const offset = Number(trigger.offsetMinutes ?? 0);
  if (offset === 0) {
    return event;
  }
  return `${event}${offset > 0 ? "后" : "前"} ${Math.abs(offset)} 分钟`;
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
const MAX_FURNITURE = 200;
const MAX_WALL_NODES = 512;
const MAX_WALLS = 512;
const FURNITURE_KINDS: readonly LayoutFurnitureKind[] = [
  "bed",
  "sofa",
  "armchair",
  "coffee-table",
  "dining-table",
  "chair",
  "desk",
  "wardrobe",
  "cabinet",
  "fridge",
  "tv",
  "plant",
  "ceiling-light",
  "pendant-light",
  "floor-lamp",
  "table-lamp",
  "wall-ac",
  "floor-ac",
  "smart-speaker",
  "soundbar"
];
const DEVICE_MODELS: readonly LayoutDeviceModel[] = [
  "ceiling-light",
  "pendant-light",
  "floor-lamp",
  "table-lamp",
  "wall-ac",
  "floor-ac",
  "smart-speaker",
  "soundbar"
];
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

function validateRoom(
  input: unknown,
  canvasWidth: number,
  canvasHeight: number,
  wallIds: ReadonlySet<string> | null = null
): LayoutRoom {
  if (typeof input !== "object" || input === null) {
    throw new Error("房间数据无效");
  }
  const room = input as Record<string, unknown>;
  const id = typeof room.id === "string" ? room.id.trim() : "";
  const name = typeof room.name === "string" ? room.name.trim() : "";
  if (!id || !name) {
    throw new Error("房间缺少 ID 或名称");
  }

  const rawWallIds = room.wallIds;
  if (rawWallIds !== undefined && rawWallIds !== null && !Array.isArray(rawWallIds)) {
    throw new Error("房间边界墙数据无效");
  }
  const boundary: string[] = [];
  if (Array.isArray(rawWallIds)) {
    for (const item of rawWallIds) {
      if (typeof item !== "string" || !item.trim()) {
        throw new Error("房间边界墙 ID 无效");
      }
      if (!boundary.includes(item)) {
        boundary.push(item);
      }
    }
  }
  if (boundary.length > 0) {
    if (!wallIds) {
      throw new Error(`房间「${name}」引用了墙体，但布局缺少墙图`);
    }
    if (boundary.length < 3) {
      throw new Error(`房间「${name}」的边界墙不足以围成闭环`);
    }
    for (const wallId of boundary) {
      if (!wallIds.has(wallId)) {
        throw new Error(`房间「${name}」引用了不存在的墙体：${wallId}`);
      }
    }
    // 轮廓由墙图推导，这里只保留引用；x/y/width/height 在墙图水合后回填。
    return { id, name, x: 0, y: 0, width: 0, height: 0, wallIds: boundary };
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

/** 墙节点校验：ID 唯一、坐标有限且落在画布内。 */
function validateWallNodes(input: unknown, canvasWidth: number, canvasHeight: number): LayoutWallNode[] {
  if (input === undefined || input === null) {
    return [];
  }
  if (!Array.isArray(input)) {
    throw new Error("墙节点数据必须是数组");
  }
  if (input.length > MAX_WALL_NODES) {
    throw new Error(`墙节点数量不能超过 ${MAX_WALL_NODES} 个`);
  }
  const seen = new Set<string>();
  return input.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw new Error("墙节点数据无效");
    }
    const node = item as Record<string, unknown>;
    const id = typeof node.id === "string" ? node.id.trim() : "";
    if (!id || id.length > 64) {
      throw new Error("墙节点缺少有效 ID");
    }
    if (seen.has(id)) {
      throw new Error(`墙节点 ID 重复：${id}`);
    }
    seen.add(id);
    const x = Number(node.x);
    const y = Number(node.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error("墙节点坐标必须是有限数值");
    }
    if (x < -BOUNDS_EPSILON || y < -BOUNDS_EPSILON || x > canvasWidth + BOUNDS_EPSILON || y > canvasHeight + BOUNDS_EPSILON) {
      throw new Error("墙节点超出画布范围");
    }
    return { id, x, y } satisfies LayoutWallNode;
  });
}

/** 墙段校验：端点必须存在且不重合，房间引用去重。 */
function validateWallEdges(input: unknown, nodes: readonly LayoutWallNode[]): LayoutWallEdge[] {
  if (input === undefined || input === null) {
    return [];
  }
  if (!Array.isArray(input)) {
    throw new Error("墙体数据必须是数组");
  }
  if (input.length > MAX_WALLS) {
    throw new Error(`墙体数量不能超过 ${MAX_WALLS} 段`);
  }
  const nodeIds = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  return input.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw new Error("墙体数据无效");
    }
    const wall = item as Record<string, unknown>;
    const id = typeof wall.id === "string" ? wall.id.trim() : "";
    if (!id || id.length > 64) {
      throw new Error("墙体缺少有效 ID");
    }
    if (seen.has(id)) {
      throw new Error(`墙体 ID 重复：${id}`);
    }
    seen.add(id);
    const a = typeof wall.a === "string" ? wall.a.trim() : "";
    const b = typeof wall.b === "string" ? wall.b.trim() : "";
    if (!nodeIds.has(a) || !nodeIds.has(b)) {
      throw new Error(`墙体 ${id} 引用了不存在的墙节点`);
    }
    if (a === b) {
      throw new Error(`墙体 ${id} 两端不能是同一个墙节点`);
    }
    const roomIds = Array.isArray(wall.roomIds)
      ? [...new Set(wall.roomIds.filter((roomId): roomId is string => typeof roomId === "string" && roomId.trim() !== "").map((roomId) => roomId.trim()))]
      : [];
    const thickness = wall.thicknessM === null || wall.thicknessM === undefined
      ? null
      : clampNumber(wall.thicknessM, 0.04, 0.6, 0.12);
    return { id, a, b, thicknessM: thickness, roomIds } satisfies LayoutWallEdge;
  });
}

export function validateLayout(input: unknown): FloorLayout {
  const value = input as Partial<FloorLayout>;
  if (!value.name || typeof value.name !== "string") {
    throw new Error("布局名称不能为空");
  }
  if (!Number.isFinite(value.width) || !Number.isFinite(value.height) || (value.width ?? 0) <= 0 || (value.height ?? 0) <= 0) {
    throw new Error("布局尺寸必须为正数");
  }
  const wallNodes = validateWallNodes(value.wallNodes, value.width as number, value.height as number);
  const walls = validateWallEdges(value.walls, wallNodes);
  const hasWallGraph = walls.length > 0;
  const wallIdSet = new Set(walls.map((wall) => wall.id));
  const rooms = Array.isArray(value.rooms)
    ? value.rooms.map((room) => validateRoom(room, value.width as number, value.height as number, hasWallGraph ? wallIdSet : null))
    : [];
  if (hasWallGraph) {
    const graphErrors = validateLayoutWallGraph({ nodes: wallNodes, walls }, rooms);
    if (graphErrors.length > 0) {
      throw new Error(graphErrors[0]);
    }
  }
  const syncedRooms = hasWallGraph ? syncRoomsWithWalls(rooms, { nodes: wallNodes, walls }) : rooms;
  for (let index = 0; index < rooms.length; index += 1) {
    const source = rooms[index];
    if (Array.isArray(source.wallIds) && source.wallIds.length > 0) {
      const synced = syncedRooms[index];
      if (!Array.isArray(synced.points) || synced.points.length < 3) {
        throw new Error(`房间「${source.name}」无法从墙图推导轮廓`);
      }
    }
  }
  const devices: LayoutDevice[] = (Array.isArray(value.devices) ? value.devices : []).map((device) => {
    if (!device || !device.entityId || !Number.isFinite(device.x) || !Number.isFinite(device.y)) {
      throw new Error("设备落点数据无效");
    }
    // 设备模型只接受家具库里的设备类白名单，未知值回收为「自动映射」。
    const model = DEVICE_MODELS.find((candidate) => candidate === device.model) ?? null;
    return { entityId: device.entityId, x: device.x, y: device.y, model };
  });
  const calibration = validateCalibration(value.calibration);
  const legacyScale = Number.isFinite(value.scale) && (value.scale as number) > 0 ? (value.scale as number) : null;
  const openings = validateOpenings(value.openings);
  const furniture = validateFurniture(value.furniture, value.width as number, value.height as number);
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
    imageLocked: value.imageLocked === true,
    width: value.width as number,
    height: value.height as number,
    scale: calibration?.metersPerPixel ?? legacyScale,
    calibration,
    rooms: syncedRooms,
    devices,
    wallNodes,
    walls,
    openings,
    furniture,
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

const FURNITURE_COLOR = /^#[0-9a-fA-F]{6}$/;

function normalizeRotation(value: unknown): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return ((Math.round(Number(value) * 10) / 10) % 360 + 360) % 360;
}

/** 家具校验：种类白名单、尺寸/朝向收敛到可用范围，颜色只接受 #RRGGBB。 */
function validateFurniture(input: unknown, canvasWidth: number, canvasHeight: number): LayoutFurniture[] {
  if (input === undefined || input === null) {
    return [];
  }
  if (!Array.isArray(input)) {
    throw new Error("家具数据必须是数组");
  }
  if (input.length > MAX_FURNITURE) {
    throw new Error(`家具数量不能超过 ${MAX_FURNITURE} 件`);
  }
  const seen = new Set<string>();
  return input.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw new Error("家具数据无效");
    }
    const furniture = item as Record<string, unknown>;
    const id = typeof furniture.id === "string" ? furniture.id.trim() : "";
    if (!id || id.length > 64) {
      throw new Error("家具缺少有效 ID");
    }
    if (seen.has(id)) {
      throw new Error(`家具 ID 重复：${id}`);
    }
    seen.add(id);
    const kind = FURNITURE_KINDS.find((candidate) => candidate === furniture.kind);
    if (!kind) {
      throw new Error("家具种类不在支持范围内");
    }
    const x = Number(furniture.x);
    const y = Number(furniture.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > canvasWidth || y < 0 || y > canvasHeight) {
      throw new Error("家具落点超出画布范围");
    }
    const color = typeof furniture.color === "string" && FURNITURE_COLOR.test(furniture.color)
      ? furniture.color.toLowerCase()
      : null;
    return {
      id,
      kind,
      x,
      y,
      widthM: clampNumber(furniture.widthM, 0.2, 6, 1),
      depthM: clampNumber(furniture.depthM, 0.2, 6, 1),
      rotation: normalizeRotation(furniture.rotation),
      color,
      updatedAt: typeof furniture.updatedAt === "string" && furniture.updatedAt ? furniture.updatedAt : new Date().toISOString()
    } satisfies LayoutFurniture;
  });
}
