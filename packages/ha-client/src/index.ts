import type { Entity } from "@homepivot/shared";

export interface HaConfig {
  url: string;
  token: string;
  mode: "live" | "mock";
}

export type StateListener = (entity: Entity) => void;

export interface ActionExpectation {
  state?: string;
  attributes?: Record<string, unknown>;
}

export interface ActionDescriptor {
  domain: string;
  service: string;
  expected: (params: Record<string, unknown>) => ActionExpectation;
}

/**
 * HA 区域注册表快照。
 *
 * Home Assistant 的 `/api/states` 通常不返回 area_id，实体所属区域只能通过
 * 注册表推导：entity_registry.entity_id → device_id/area_id → area_registry.name。
 * 注册表不可用（非管理员令牌、接口关闭、超时）时返回 available=false 的空快照，
 * 同步继续保持成功，只是区域为空。
 */
export interface HaRegistrySnapshot {
  available: boolean;
  reason: string | null;
  /** area_id → 区域显示名称 */
  areas: Map<string, string>;
  /** entity_id → area_id */
  entityAreas: Map<string, string>;
}

export function emptyRegistrySnapshot(reason: string | null = null): HaRegistrySnapshot {
  return { available: false, reason, areas: new Map(), entityAreas: new Map() };
}

/** `/api/config` 的版本读取结果；失败时 version 为 null，reason 给出可读原因。 */
export interface HaVersionResult {
  version: string | null;
  reason: string | null;
}

const REGISTRY_REQUESTS = [
  { id: 1, type: "config/area_registry/list", label: "区域注册表" },
  { id: 2, type: "config/device_registry/list", label: "设备注册表" },
  { id: 3, type: "config/entity_registry/list", label: "实体注册表" }
] as const;

/** 把 Home Assistant 的错误码翻译成可执行的排查提示，避免面板出现“未知错误”。 */
export function describeRegistryError(error: { code?: string; message?: string } | undefined): string {
  const code = error?.code ?? "";
  const detail = error?.message ? `（${error.message}）` : "";
  switch (code) {
    case "unauthorized":
      return `令牌权限不足，需要管理员长期访问令牌${detail}`;
    case "unknown_command":
      return `当前 Home Assistant 版本不支持该注册表接口${detail}`;
    case "not_found":
      return `注册表数据不存在${detail}`;
    default:
      return `命令被拒绝：${code || error?.message || "未返回错误码"}${detail}`;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/**
 * 把三个注册表接口的原始返回整理成 entity→area 映射。
 * 优先级：实体自身的 area_id 覆盖 > 所属设备的 area_id；找不到区域名则视为未分配。
 */
export function buildRegistrySnapshot(input: {
  areas: unknown;
  devices: unknown;
  entities: unknown;
}): HaRegistrySnapshot {
  const areas = new Map<string, string>();
  for (const item of records(input.areas)) {
    const areaId = typeof item.area_id === "string" ? item.area_id : "";
    const name = typeof item.name === "string" ? item.name : "";
    if (areaId && name) {
      areas.set(areaId, name);
    }
  }

  const deviceAreas = new Map<string, string>();
  for (const item of records(input.devices)) {
    const deviceId = typeof item.id === "string" ? item.id : "";
    const areaId = typeof item.area_id === "string" ? item.area_id : "";
    if (deviceId && areaId) {
      deviceAreas.set(deviceId, areaId);
    }
  }

  const entityAreas = new Map<string, string>();
  for (const item of records(input.entities)) {
    const entityId = typeof item.entity_id === "string" ? item.entity_id : "";
    if (!entityId) {
      continue;
    }
    const ownArea = typeof item.area_id === "string" && item.area_id ? item.area_id : "";
    const deviceId = typeof item.device_id === "string" ? item.device_id : "";
    const areaId = ownArea || (deviceId ? deviceAreas.get(deviceId) ?? "" : "");
    if (areaId && areas.has(areaId)) {
      entityAreas.set(entityId, areaId);
    }
  }

  return { available: true, reason: null, areas, entityAreas };
}

/** 从快照解析实体区域显示名；没有映射时返回 null（保持「区域为空」而不是伪造值）。 */
export function resolveEntityArea(snapshot: HaRegistrySnapshot, entityId: string): string | null {
  const areaId = snapshot.entityAreas.get(entityId);
  if (!areaId) {
    return null;
  }
  return snapshot.areas.get(areaId) ?? null;
}

/**
 * 断线重连退避：1s 起，逐次翻倍，最长 30s；与前端 `/ws/events` 的策略保持一致，
 * 避免 HA 重启时两端用不同节奏反复打满连接。
 */
export function reconnectDelay(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const normalized = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(maxMs, baseMs * 2 ** Math.min(normalized, 5));
}

export type HaSocketStatus = "idle" | "connecting" | "connected" | "reconnecting" | "unauthorized" | "disconnected";

export interface HaSocketState {
  status: HaSocketStatus;
  reconnectAttempts: number;
  lastError: string | null;
  lastErrorAt: string | null;
  connectedAt: string | null;
  lastMessageAt: string | null;
}

export interface HaClientOptions {
  /** 允许测试替换 WebSocket 实现（默认用 Node 内置 WebSocket）。 */
  WebSocketImpl?: typeof WebSocket;
  retryBaseMs?: number;
  retryMaxMs?: number;
  registryTimeoutMs?: number;
  setTimeoutImpl?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutImpl?: (handle: ReturnType<typeof setTimeout>) => void;
  now?: () => Date;
}

interface ParamRule {
  type: "number" | "string";
  min?: number;
  max?: number;
  integer?: boolean;
}

interface ActionSpec extends ActionDescriptor {
  /** 允许的参数白名单；未列出的参数直接拒绝，避免把任意载荷透传给 Home Assistant。 */
  params: Record<string, ParamRule>;
}

/** 亮度百分比换算到 HA 的 0–255 亮度。 */
function brightnessFromPercent(percent: number): number {
  return Math.round((percent / 100) * 255);
}

const ALLOWED_ACTIONS: Record<string, ActionSpec> = {
  "light.turn_on": {
    domain: "light",
    service: "turn_on",
    params: {
      brightness_pct: { type: "number", min: 1, max: 100, integer: true },
      color_temp_kelvin: { type: "number", min: 1000, max: 12000, integer: true }
    },
    expected: (params) => {
      const attributes: Record<string, unknown> = {};
      if (typeof params.brightness_pct === "number") {
        attributes.brightness = brightnessFromPercent(params.brightness_pct);
      }
      if (typeof params.color_temp_kelvin === "number") {
        attributes.color_temp_kelvin = params.color_temp_kelvin;
      }
      return { state: "on", attributes };
    }
  },
  "light.turn_off": {
    domain: "light",
    service: "turn_off",
    params: {},
    expected: () => ({ state: "off" })
  },
  "fan.turn_on": {
    domain: "fan",
    service: "turn_on",
    params: {
      percentage: { type: "number", min: 1, max: 100, integer: true }
    },
    expected: (params) => ({
      state: "on",
      attributes: typeof params.percentage === "number" ? { percentage: params.percentage } : {}
    })
  },
  "fan.turn_off": {
    domain: "fan",
    service: "turn_off",
    params: {},
    expected: () => ({ state: "off" })
  },
  "fan.set_percentage": {
    domain: "fan",
    service: "set_percentage",
    params: {
      percentage: { type: "number", min: 0, max: 100, integer: true }
    },
    expected: (params) => ({
      attributes: { percentage: params.percentage },
      ...(typeof params.percentage === "number" ? { state: params.percentage > 0 ? "on" : "off" } : {})
    })
  },
  "cover.open_cover": {
    domain: "cover",
    service: "open_cover",
    params: {},
    expected: () => ({ state: "open" })
  },
  "cover.close_cover": {
    domain: "cover",
    service: "close_cover",
    params: {},
    expected: () => ({ state: "closed" })
  },
  "climate.set_temperature": {
    domain: "climate",
    service: "set_temperature",
    params: {
      temperature: { type: "number", min: -10, max: 50 }
    },
    expected: (params) => ({ attributes: { temperature: params.temperature } })
  },
  "climate.set_fan_mode": {
    domain: "climate",
    service: "set_fan_mode",
    params: {
      fan_mode: { type: "string" }
    },
    expected: (params) => ({ attributes: { fan_mode: params.fan_mode } })
  },
  "climate.set_hvac_mode": {
    domain: "climate",
    service: "set_hvac_mode",
    params: {
      hvac_mode: { type: "string" }
    },
    // Home Assistant 把温控模式放在 state 上，而不是属性里。
    expected: (params) => ({ state: typeof params.hvac_mode === "string" ? params.hvac_mode : undefined })
  },
  "climate.set_swing_mode": {
    domain: "climate",
    service: "set_swing_mode",
    params: {
      swing_mode: { type: "string" }
    },
    expected: (params) => ({ attributes: { swing_mode: params.swing_mode } })
  }
};

function validateParams(action: string, params: Record<string, unknown>): Record<string, unknown> {
  const spec = ALLOWED_ACTIONS[action];
  if (!spec) {
    throw new Error(`不支持的动作：${action}`);
  }
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new Error("动作参数必须是对象");
  }
  const unknownKey = Object.keys(params).find((key) => !(key in spec.params));
  if (unknownKey) {
    throw new Error(`动作 ${action} 不支持参数 ${unknownKey}`);
  }
  const result: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(spec.params)) {
    const value = params[key];
    if (value === undefined) {
      continue;
    }
    if (rule.type === "number") {
      const numeric = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(numeric)) {
        throw new Error(`参数 ${key} 必须是数值`);
      }
      if (rule.integer && !Number.isInteger(numeric)) {
        throw new Error(`参数 ${key} 必须是整数`);
      }
      if (rule.min !== undefined && numeric < rule.min) {
        throw new Error(`参数 ${key} 不能小于 ${rule.min}`);
      }
      if (rule.max !== undefined && numeric > rule.max) {
        throw new Error(`参数 ${key} 不能大于 ${rule.max}`);
      }
      result[key] = numeric;
      continue;
    }
    const text = typeof value === "string" ? value.trim() : "";
    if (!text || text.length > 64) {
      throw new Error(`参数 ${key} 必须是有效字符串`);
    }
    result[key] = text;
  }
  return result;
}

export function actionDescriptor(action: string): ActionDescriptor | null {
  const spec = ALLOWED_ACTIONS[action];
  return spec ? { domain: spec.domain, service: spec.service, expected: spec.expected } : null;
}


/** 当前允许下发的动作服务列表，供规则草稿等能力校验。 */
export function supportedServices(): string[] {
  return Object.keys(ALLOWED_ACTIONS);
}

const MOCK_REGISTRY: HaRegistrySnapshot = {
  available: true,
  reason: null,
  areas: new Map([
    ["living", "客厅"],
    ["bedroom", "卧室"],
    ["hall", "走廊"]
  ]),
  entityAreas: new Map([
    ["light.living", "living"],
    ["cover.window", "living"],
    ["fan.bedroom", "bedroom"],
    ["climate.hall", "hall"]
  ])
};

export class HaClient {
  private config: HaConfig;
  private listeners = new Set<StateListener>();
  private reconnectListeners = new Set<() => void>();
  private mockStates = new Map<string, Entity>();
  private socket: WebSocket | null = null;
  private registry: HaRegistrySnapshot = emptyRegistrySnapshot();
  private socketStatus: HaSocketStatus = "idle";
  private reconnectAttempts = 0;
  private lastError: string | null = null;
  private lastErrorAt: string | null = null;
  private connectedAt: string | null = null;
  private lastMessageAt: string | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private everConnected = false;
  private readonly options: Required<Pick<HaClientOptions, "retryBaseMs" | "retryMaxMs" | "registryTimeoutMs">>
    & Omit<HaClientOptions, "retryBaseMs" | "retryMaxMs" | "registryTimeoutMs">;

  constructor(config: HaConfig, options: HaClientOptions = {}) {
    this.config = config;
    this.options = {
      retryBaseMs: 1000,
      retryMaxMs: 30000,
      registryTimeoutMs: 6000,
      ...options
    };
    if (config.mode === "mock") {
      this.registry = MOCK_REGISTRY;
      this.seedMock();
    }
  }

  private nowIso(): string {
    return (this.options.now?.() ?? new Date()).toISOString();
  }

  private get wsImpl(): typeof WebSocket {
    return this.options.WebSocketImpl ?? WebSocket;
  }

  private schedule(handler: () => void, ms: number): ReturnType<typeof setTimeout> {
    return this.options.setTimeoutImpl?.(handler, ms) ?? setTimeout(handler, ms);
  }

  private clearScheduled(handle: ReturnType<typeof setTimeout>): void {
    if (this.options.clearTimeoutImpl) {
      this.options.clearTimeoutImpl(handle);
      return;
    }
    clearTimeout(handle);
  }

  updateConfig(config: HaConfig): void {
    const previous = this.config;
    this.config = config;
    if (config.mode === "mock") {
      this.registry = MOCK_REGISTRY;
      this.stopWebSocket();
      if (this.mockStates.size === 0) {
        this.seedMock();
      }
      return;
    }
    if (previous.url !== config.url || previous.token !== config.token || previous.mode !== config.mode) {
      // 地址或令牌变更后旧连接已经无效，先断开再按新配置重连。
      this.registry = emptyRegistrySnapshot("配置已更新，等待重新同步");
      this.stopWebSocket();
    }
  }

  /** 注册表快照（只读副本），供同步与自检读取。 */
  registrySnapshot(): HaRegistrySnapshot {
    return {
      available: this.registry.available,
      reason: this.registry.reason,
      areas: new Map(this.registry.areas),
      entityAreas: new Map(this.registry.entityAreas)
    };
  }

  socketState(): HaSocketState {
    return {
      status: this.socketStatus,
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
      lastErrorAt: this.lastErrorAt,
      connectedAt: this.connectedAt,
      lastMessageAt: this.lastMessageAt
    };
  }

  onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => this.reconnectListeners.delete(listener);
  }

  private seedMock(): void {
    const now = new Date().toISOString();
    const seeds: Entity[] = [
      {
        id: "light.living",
        domain: "light",
        name: "客厅灯",
        area: "客厅",
        state: "off",
        attributes: {
          friendly_name: "客厅灯",
          supported_color_modes: ["brightness", "color_temp"],
          brightness: 0,
          color_mode: "color_temp",
          color_temp_kelvin: 4000,
          min_color_temp_kelvin: 2000,
          max_color_temp_kelvin: 6500
        },
        updatedAt: now
      },
      {
        id: "fan.bedroom",
        domain: "fan",
        name: "卧室风扇",
        area: "卧室",
        state: "off",
        attributes: { friendly_name: "卧室风扇", percentage: 0, percentage_step: 25 },
        updatedAt: now
      },
      {
        id: "cover.window",
        domain: "cover",
        name: "客厅窗帘",
        area: "客厅",
        state: "closed",
        attributes: { friendly_name: "客厅窗帘", current_position: 0 },
        updatedAt: now
      },
      {
        id: "climate.hall",
        domain: "climate",
        name: "走廊温控",
        area: "走廊",
        state: "heat",
        attributes: {
          friendly_name: "走廊温控",
          temperature: 20,
          current_temperature: 21.5,
          min_temp: 7,
          max_temp: 35,
          target_temp_step: 0.5,
          hvac_modes: ["off", "heat", "cool", "auto"],
          fan_modes: ["auto", "low", "medium", "high"],
          fan_mode: "auto",
          swing_modes: ["off", "vertical", "horizontal", "both"],
          swing_mode: "off"
        },
        updatedAt: now
      }
    ];
    for (const entity of seeds) {
      this.mockStates.set(entity.id, entity);
    }
  }

  /**
   * 读取区域 / 设备 / 实体三个注册表，建立 entity→area 映射。
   *
   * 用一个短连接完成三次查询后立即关闭；任一命令失败、鉴权失败或超时都返回
   * available=false 的空快照而不是抛错——注册表缺失不能拖垮实体同步。
   */
  async fetchRegistries(): Promise<HaRegistrySnapshot> {
    if (this.config.mode === "mock") {
      return this.registrySnapshot();
    }
    if (!this.config.url || !this.config.token) {
      return emptyRegistrySnapshot("尚未配置 Home Assistant 地址或令牌");
    }
    const wsUrl = this.config.url.replace(/^http/, "ws").replace(/\/$/, "") + "/api/websocket";
    const requests = REGISTRY_REQUESTS;
    return await new Promise<HaRegistrySnapshot>((resolve) => {
      let settled = false;
      let socket: WebSocket;
      try {
        socket = new this.wsImpl(wsUrl);
      } catch (error) {
        resolve(emptyRegistrySnapshot(`注册表连接失败：${error instanceof Error ? error.message : String(error)}`));
        return;
      }
      const results = new Map<number, unknown>();
      const finish = (snapshot: HaRegistrySnapshot): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.clearScheduled(timer);
        try {
          socket.close();
        } catch {
          // 已关闭的连接重复 close 无副作用。
        }
        resolve(snapshot);
      };
      const timer = this.schedule(
        () => finish(emptyRegistrySnapshot(`注册表读取超时（已完成 ${results.size}/${requests.length}）`)),
        this.options.registryTimeoutMs
      );
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "auth", access_token: this.config.token }));
      };
      socket.onmessage = (event) => {
        let message: { id?: number; type?: string; success?: boolean; result?: unknown; error?: { code?: string; message?: string } };
        try {
          message = JSON.parse(String(event.data ?? "")) as typeof message;
        } catch {
          return;
        }
        if (message.type === "auth_ok") {
          for (const request of requests) {
            socket.send(JSON.stringify({ id: request.id, type: request.type }));
          }
          return;
        }
        if (message.type === "auth_invalid") {
          finish(emptyRegistrySnapshot("注册表鉴权失败：令牌无效或已吊销"));
          return;
        }
        const request = requests.find((item) => item.id === message.id);
        if (!request) {
          return;
        }
        if (!message.success) {
          finish(emptyRegistrySnapshot(`${request.label}读取失败：${describeRegistryError(message.error)}`));
          return;
        }
        if (!Array.isArray(message.result)) {
          const shape = message.result === null ? "null" : typeof message.result;
          finish(emptyRegistrySnapshot(`${request.label}返回格式异常：期望数组，实际为 ${shape}`));
          return;
        }
        results.set(request.id, message.result);
        if (results.size === requests.length) {
          finish(buildRegistrySnapshot({
            areas: results.get(1),
            devices: results.get(2),
            entities: results.get(3)
          }));
        }
      };
      socket.onerror = () => finish(emptyRegistrySnapshot("注册表通道连接失败：无法建立 WebSocket"));
      socket.onclose = () => finish(emptyRegistrySnapshot("注册表通道已关闭：Home Assistant 中断了连接"));
    });
  }

  /** 刷新并缓存注册表；失败时缓存空快照，不抛错。 */
  async refreshRegistries(): Promise<HaRegistrySnapshot> {
    this.registry = await this.fetchRegistries();
    return this.registry;
  }

  /** 读取 HA 版本（`/api/config`）；失败时返回可读原因，不影响实体同步。 */
  async fetchVersion(): Promise<HaVersionResult> {
    if (this.config.mode === "mock") {
      return { version: "mock", reason: null };
    }
    if (!this.config.url || !this.config.token) {
      return { version: null, reason: "尚未配置 Home Assistant 地址或令牌" };
    }
    let response: Response;
    try {
      response = await fetch(`${this.config.url.replace(/\/$/, "")}/api/config`, {
        headers: { Authorization: `Bearer ${this.config.token}` }
      });
    } catch (error) {
      return {
        version: null,
        reason: `读取 HA 版本失败：无法连接 Home Assistant（${error instanceof Error ? error.message : String(error)}）`
      };
    }
    if (!response.ok) {
      const hint = response.status === 401 || response.status === 403 ? "令牌无效或权限不足" : "接口不可用";
      return { version: null, reason: `读取 HA 版本失败：${hint}（HTTP ${response.status}）` };
    }
    let payload: { version?: unknown };
    try {
      payload = (await response.json()) as { version?: unknown };
    } catch {
      return { version: null, reason: "读取 HA 版本失败：/api/config 返回内容不是有效 JSON" };
    }
    if (typeof payload.version !== "string" || !payload.version) {
      return { version: null, reason: "读取 HA 版本失败：/api/config 未返回 version 字段" };
    }
    return { version: payload.version, reason: null };
  }

  resolveArea(entityId: string): string | null {
    return resolveEntityArea(this.registry, entityId);
  }

  async testConnection(): Promise<void> {
    if (this.config.mode === "mock") {
      return;
    }
    if (!this.config.url || !this.config.token) {
      throw new Error("尚未配置 Home Assistant 地址或令牌");
    }
    let response: Response;
    try {
      response = await fetch(`${this.config.url.replace(/\/$/, "")}/api/`, {
        headers: { Authorization: `Bearer ${this.config.token}` }
      });
    } catch (error) {
      throw new Error(`无法连接 Home Assistant：${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Home Assistant 鉴权失败（HTTP ${response.status}）：令牌无效、已吊销或权限不足`);
    }
    if (!response.ok) {
      throw new Error(`Home Assistant 返回 HTTP ${response.status}`);
    }
  }

  async fetchStates(): Promise<Entity[]> {
    if (this.config.mode === "mock") {
      return [...this.mockStates.values()];
    }
    const response = await fetch(`${this.config.url.replace(/\/$/, "")}/api/states`, {
      headers: { Authorization: `Bearer ${this.config.token}` }
    });
    if (!response.ok) {
      throw new Error(`Home Assistant 状态读取失败：${response.status}`);
    }
    const raw = (await response.json()) as Array<{ entity_id: string; state: string; attributes: Record<string, unknown>; last_updated: string }>;
    return raw.map((item) => ({
      id: item.entity_id,
      domain: item.entity_id.split(".")[0] ?? "unknown",
      name: typeof item.attributes.friendly_name === "string" ? item.attributes.friendly_name : item.entity_id,
      area: this.resolveArea(item.entity_id),
      state: item.state,
      attributes: item.attributes,
      updatedAt: item.last_updated
    }));
  }

  async callService(action: string, entityId: string, params: Record<string, unknown>): Promise<void> {
    const descriptor = actionDescriptor(action);
    if (!descriptor) {
      throw new Error(`不支持的动作：${action}`);
    }
    if (!entityId.startsWith(`${descriptor.domain}.`)) {
      throw new Error(`动作与目标设备域不匹配：${action} / ${entityId}`);
    }
    const safeParams = validateParams(action, params);
    if (this.config.mode === "mock") {
      const current = this.mockStates.get(entityId);
      if (!current) {
        throw new Error(`模拟设备不存在：${entityId}`);
      }
      const expected = descriptor.expected(safeParams);
      const next: Entity = {
        ...current,
        state: expected.state ?? current.state,
        attributes: expected.attributes
          ? { ...current.attributes, ...expected.attributes }
          : current.attributes,
        updatedAt: new Date().toISOString()
      };
      this.mockStates.set(entityId, next);
      this.emit(next);
      return;
    }
    const response = await fetch(
      `${this.config.url.replace(/\/$/, "")}/api/services/${descriptor.domain}/${descriptor.service}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ entity_id: entityId, ...safeParams })
      }
    );
    if (!response.ok) {
      throw new Error(`Home Assistant 服务调用失败：${response.status}`);
    }
  }

  setMockState(entityId: string, state: string, attributes: Record<string, unknown> = {}): Entity {
    const current = this.mockStates.get(entityId);
    if (!current) {
      throw new Error(`模拟设备不存在：${entityId}`);
    }
    const next: Entity = {
      ...current,
      state,
      attributes: { ...current.attributes, ...attributes },
      updatedAt: new Date().toISOString()
    };
    this.mockStates.set(entityId, next);
    this.emit(next);
    return next;
  }

  async readBack(entityId: string): Promise<Entity | null> {
    if (this.config.mode === "mock") {
      return this.mockStates.get(entityId) ?? null;
    }
    const all = await this.fetchStates();
    return all.find((item) => item.id === entityId) ?? null;
  }

  onState(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(entity: Entity): void {
    for (const listener of this.listeners) {
      listener(entity);
    }
  }

  private setSocketStatus(status: HaSocketStatus): void {
    this.socketStatus = status;
  }

  private recordSocketError(message: string): void {
    this.lastError = message;
    this.lastErrorAt = this.nowIso();
  }

  private emitReconnect(): void {
    for (const listener of this.reconnectListeners) {
      try {
        listener();
      } catch {
        // 单个回调失败不能影响重连本身。
      }
    }
  }

  startWebSocket(): void {
    if (this.config.mode !== "live") {
      return;
    }
    this.stopped = false;
    if (this.socket || this.retryTimer) {
      return;
    }
    this.connectSocket();
  }

  /** 主动断开并停止自动重连（切换回模拟模式或修改地址/令牌时调用）。 */
  stopWebSocket(): void {
    this.stopped = true;
    if (this.retryTimer) {
      this.clearScheduled(this.retryTimer);
      this.retryTimer = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      try {
        socket.close();
      } catch {
        // 连接可能已经关闭。
      }
    }
    this.reconnectAttempts = 0;
    this.setSocketStatus("disconnected");
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.config.mode !== "live") {
      return;
    }
    const delay = reconnectDelay(this.reconnectAttempts, this.options.retryBaseMs, this.options.retryMaxMs);
    this.reconnectAttempts += 1;
    this.setSocketStatus("reconnecting");
    this.retryTimer = this.schedule(() => {
      this.retryTimer = null;
      this.connectSocket();
    }, delay);
  }

  private connectSocket(): void {
    if (this.stopped || this.config.mode !== "live") {
      return;
    }
    const wsUrl = this.config.url.replace(/^http/, "ws").replace(/\/$/, "") + "/api/websocket";
    this.setSocketStatus(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");
    let socket: WebSocket;
    try {
      socket = new this.wsImpl(wsUrl);
    } catch (error) {
      this.recordSocketError(`实时通道建立失败：${error instanceof Error ? error.message : String(error)}`);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: "auth", access_token: this.config.token }));
    };
    socket.onmessage = (event) => {
      this.lastMessageAt = this.nowIso();
      const raw = String(event.data ?? "");
      if (!raw) {
        return;
      }
      let message: {
        type?: string;
        event?: { type?: string; data?: { entity_id?: string; new_state?: { state: string; attributes: Record<string, unknown>; last_updated: string } } };
      };
      try {
        message = JSON.parse(raw) as typeof message;
      } catch {
        return;
      }
      if (message.type === "auth_ok") {
        this.reconnectAttempts = 0;
        this.connectedAt = this.nowIso();
        this.lastError = null;
        this.setSocketStatus("connected");
        socket.send(JSON.stringify({ id: 1, type: "subscribe_events", event_type: "state_changed" }));
        // 重连/首连都刷新一次注册表，HA 重启后区域映射不会停留在旧缓存。
        void this.refreshRegistries();
        if (this.everConnected) {
          this.emitReconnect();
        } else {
          this.everConnected = true;
        }
        return;
      }
      if (message.type === "auth_invalid") {
        this.recordSocketError("实时通道鉴权失败：令牌无效或已吊销");
        this.setSocketStatus("unauthorized");
        // 令牌错误重试也不会成功，停在这里等用户修改配置。
        this.stopped = true;
        try {
          socket.close();
        } catch {
          // 忽略关闭异常。
        }
        return;
      }
      if (message.event?.type !== "state_changed") {
        return;
      }
      const data = message.event.data;
      if (!data?.entity_id || !data.new_state) {
        return;
      }
      const entity: Entity = {
        id: data.entity_id,
        domain: data.entity_id.split(".")[0] ?? "unknown",
        name: typeof data.new_state.attributes.friendly_name === "string" ? data.new_state.attributes.friendly_name : data.entity_id,
        area: this.resolveArea(data.entity_id),
        state: data.new_state.state,
        attributes: data.new_state.attributes,
        updatedAt: data.new_state.last_updated
      };
      this.emit(entity);
    };
    socket.onerror = () => {
      this.recordSocketError("实时通道连接异常");
    };
    socket.onclose = (event) => {
      this.socket = null;
      if (this.stopped) {
        return;
      }
      if (!this.lastError) {
        this.recordSocketError(`实时通道已断开（code ${event.code}）`);
      }
      this.scheduleReconnect();
    };
  }
}

