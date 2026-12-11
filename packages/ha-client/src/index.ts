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

export class HaClient {
  private config: HaConfig;
  private listeners = new Set<StateListener>();
  private mockStates = new Map<string, Entity>();
  private socket: WebSocket | null = null;

  constructor(config: HaConfig) {
    this.config = config;
    if (config.mode === "mock") {
      this.seedMock();
    }
  }

  updateConfig(config: HaConfig): void {
    this.config = config;
    if (config.mode === "mock" && this.mockStates.size === 0) {
      this.seedMock();
    }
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

  async testConnection(): Promise<void> {
    if (this.config.mode === "mock") {
      return;
    }
    const response = await fetch(`${this.config.url.replace(/\/$/, "")}/api/`, {
      headers: { Authorization: `Bearer ${this.config.token}` }
    });
    if (!response.ok) {
      throw new Error(`Home Assistant 返回 ${response.status}`);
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
      area: typeof item.attributes.area_id === "string" ? item.attributes.area_id : null,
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

  startWebSocket(): void {
    if (this.config.mode !== "live" || this.socket) {
      return;
    }
    const wsUrl = this.config.url.replace(/^http/, "ws").replace(/\/$/, "") + "/api/websocket";
    const socket = new WebSocket(wsUrl);
    this.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: "auth", access_token: this.config.token }));
    };
    socket.onmessage = (event) => {
      const raw = String(event.data ?? "");
      if (!raw) {
        return;
      }
      const message = JSON.parse(raw) as { type?: string; event?: { type?: string; data?: { entity_id?: string; new_state?: { state: string; attributes: Record<string, unknown>; last_updated: string } } } };
      if (message.type === "auth_ok") {
        socket.send(JSON.stringify({ id: 1, type: "subscribe_events", event_type: "state_changed" }));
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
        area: typeof data.new_state.attributes.area_id === "string" ? data.new_state.attributes.area_id : null,
        state: data.new_state.state,
        attributes: data.new_state.attributes,
        updatedAt: data.new_state.last_updated
      };
      this.emit(entity);
    };
    socket.onclose = () => {
      this.socket = null;
      setTimeout(() => this.startWebSocket(), 3000);
    };
  }
}
