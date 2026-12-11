import type { Entity } from "@homepivot/shared";

export interface HaConfig {
  url: string;
  token: string;
  mode: "live" | "mock";
}

export type StateListener = (entity: Entity) => void;

const ALLOWED_ACTIONS: Record<string, { domain: string; service: string; expected: (params: Record<string, unknown>) => { state?: string; attribute?: [string, unknown] } }> = {
  "light.turn_on": { domain: "light", service: "turn_on", expected: () => ({ state: "on" }) },
  "light.turn_off": { domain: "light", service: "turn_off", expected: () => ({ state: "off" }) },
  "fan.turn_on": { domain: "fan", service: "turn_on", expected: () => ({ state: "on" }) },
  "fan.turn_off": { domain: "fan", service: "turn_off", expected: () => ({ state: "off" }) },
  "cover.open_cover": { domain: "cover", service: "open_cover", expected: () => ({ state: "open" }) },
  "cover.close_cover": { domain: "cover", service: "close_cover", expected: () => ({ state: "closed" }) },
  "climate.set_temperature": {
    domain: "climate",
    service: "set_temperature",
    expected: (params) => ({ attribute: ["temperature", params.temperature] })
  }
};

export function actionDescriptor(action: string): { domain: string; service: string; expected: (params: Record<string, unknown>) => { state?: string; attribute?: [string, unknown] } } | null {
  return ALLOWED_ACTIONS[action] ?? null;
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
      { id: "light.living", domain: "light", name: "客厅灯", area: "客厅", state: "off", attributes: {}, updatedAt: now },
      { id: "fan.bedroom", domain: "fan", name: "卧室风扇", area: "卧室", state: "off", attributes: {}, updatedAt: now },
      { id: "cover.window", domain: "cover", name: "客厅窗帘", area: "客厅", state: "closed", attributes: {}, updatedAt: now },
      { id: "climate.hall", domain: "climate", name: "走廊温控", area: "走廊", state: "heat", attributes: { temperature: 20 }, updatedAt: now }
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
    if (this.config.mode === "mock") {
      const current = this.mockStates.get(entityId);
      if (!current) {
        throw new Error(`模拟设备不存在：${entityId}`);
      }
      const expected = descriptor.expected(params);
      const next: Entity = {
        ...current,
        state: expected.state ?? current.state,
        attributes: expected.attribute
          ? { ...current.attributes, [expected.attribute[0]]: expected.attribute[1] }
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
        body: JSON.stringify({ entity_id: entityId, ...params })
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
