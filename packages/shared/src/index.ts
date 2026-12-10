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

export interface LayoutDevice {
  entityId: string;
  x: number;
  y: number;
}

export interface LayoutRoom {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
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
  width: number;
  height: number;
  scale: number | null;
  /** 两点比例标定结果；null 表示尚未标定。 */
  calibration: LayoutCalibration | null;
  rooms: LayoutRoom[];
  devices: LayoutDevice[];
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

/** 房间面积（平方米）。未标定时返回 null。 */
export function roomAreaSquareMeters(
  room: Pick<LayoutRoom, "width" | "height">,
  metersPerPixel: number | null | undefined
): number | null {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return null;
  }
  return room.width * room.height * metersPerPixel * metersPerPixel;
}

export interface RuleCondition {
  entityId: string;
  operator: "eq" | "neq" | "gt" | "lt";
  value: string | number;
}

export interface RuleAction {
  entityId: string;
  service: string;
  params: Record<string, unknown>;
}

export interface RuleDefinition {
  id: string;
  name: string;
  condition: RuleCondition;
  action: RuleAction;
  mode: "suggest" | "auto";
  enabled: boolean;
  grantedBy: string | null;
  createdAt: string;
}

export interface RuleRun {
  id: string;
  ruleId: string;
  status: "suggested" | "executed" | "blocked" | "error";
  detail: string;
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
  appVersion: string;
  createdAt: string;
  data: {
    settings: HaSettings;
    users: BackupUser[];
    layouts: FloorLayout[];
    rules: RuleDefinition[];
    layoutImage: {
      contentType: string;
      data: string;
    } | null;
  };
}
