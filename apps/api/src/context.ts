import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Store } from "@homepivot/storage";
import { HaClient, actionDescriptor } from "@homepivot/ha-client";
import { conditionMatches, newToken, readBackMatches } from "@homepivot/domain";
import type { AiSettings, CommandTicket, Entity, HaSettings, RuleDefinition } from "@homepivot/shared";

export interface AppOptions {
  dataDir: string;
  gatewayMode: boolean;
  gatewayPrefix: string;
  socketPath: string;
}

export interface AppContext {
  store: Store;
  ha: HaClient;
  options: AppOptions;
  settings(): HaSettings;
  saveSettings(patch: Partial<HaSettings>): HaSettings;
  aiSettings(): AiSettings;
  saveAiSettings(patch: Partial<AiSettings>): AiSettings;
  syncEntities(): Promise<Entity[]>;
  upsertEntity(entity: Entity, source: string): void;
  executeCommand(input: { entityId: string; action: string; params: Record<string, unknown>; actor: string }): Promise<CommandTicket>;
  evaluateRules(entity: Entity): Promise<void>;
  broadcast(payload: unknown): void;
  addSocket(socket: unknown): void;
  removeSocket(socket: unknown): void;
  configPath(): string;
}

function now(): string {
  return new Date().toISOString();
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") {
    return fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function createContext(options: AppOptions): AppContext {
  const store = new Store(options.dataDir);
  const initial = store.getSetting<HaSettings>("ha", {
    url: process.env.HA_URL ?? "",
    token: process.env.HA_TOKEN ?? "",
    mode: process.env.HA_MODE === "live" ? "live" : "mock",
    allowedTargets: []
  });
  let ha = new HaClient(initial);
  const defaultAiSettings: AiSettings = {
    provider: "openai-compatible",
    baseUrl: "",
    apiKey: "",
    model: ""
  };

  const sockets = new Set<{ send(data: string): void }>();

  const context: AppContext = {
    store,
    get ha() {
      return ha;
    },
    options,
    settings() {
      return store.getSetting<HaSettings>("ha", initial);
    },
    saveSettings(patch) {
      const current = context.settings();
      const next: HaSettings = {
        url: patch.url ?? current.url,
        token: patch.token ?? current.token,
        mode: patch.mode ?? current.mode,
        allowedTargets: patch.allowedTargets ?? current.allowedTargets
      };
      store.setSetting("ha", next);
      ha.updateConfig(next);
      if (next.mode === "live") {
        ha.startWebSocket();
      }
      return next;
    },
    aiSettings() {
      return store.getSetting<AiSettings>("ai", defaultAiSettings);
    },
    saveAiSettings(patch) {
      const current = context.aiSettings();
      const next: AiSettings = {
        provider: patch.provider ?? current.provider,
        baseUrl: patch.baseUrl ?? current.baseUrl,
        apiKey: patch.apiKey ?? current.apiKey,
        model: patch.model ?? current.model
      };
      store.setSetting("ai", next);
      return next;
    },
    async syncEntities() {
      const entities = await ha.fetchStates();
      for (const entity of entities) {
        context.upsertEntity(entity, "ha-sync");
      }
      store.audit("system", "sync", "entities", `同步 ${entities.length} 个实体`);
      context.broadcast({ type: "sync", count: entities.length });
      return entities;
    },
    upsertEntity(entity, source) {
      store.db.prepare(`
        INSERT INTO entities(id, domain, name, area, state, attributes, updated_at)
        VALUES(?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          domain = excluded.domain,
          name = excluded.name,
          area = excluded.area,
          state = excluded.state,
          attributes = excluded.attributes,
          updated_at = excluded.updated_at
      `).run(entity.id, entity.domain, entity.name, entity.area, entity.state, JSON.stringify(entity.attributes), entity.updatedAt);
      store.db.prepare(`
        INSERT INTO facts(entity_id, state, attributes, source, observed_at) VALUES(?, ?, ?, ?, ?)
      `).run(entity.id, entity.state, JSON.stringify(entity.attributes), source, entity.updatedAt);
    },
    async executeCommand(input) {
      const id = randomUUID();
      const createdAt = now();
      const descriptor = actionDescriptor(input.action);
      const settings = context.settings();
      const allowed = settings.allowedTargets.includes(input.entityId);
      if (!descriptor || !allowed) {
        const ticket: CommandTicket = {
          id,
          entityId: input.entityId,
          action: input.action,
          params: input.params,
          requestedBy: input.actor,
          status: "rejected",
          detail: !descriptor ? "不支持的动作" : "目标设备不在允许列表中",
          createdAt,
          updatedAt: createdAt
        };
        store.db.prepare(`
          INSERT INTO commands(id, entity_id, action, params, requested_by, status, detail, created_at, updated_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, input.entityId, input.action, JSON.stringify(input.params), input.actor, ticket.status, ticket.detail, createdAt, createdAt);
        store.audit(input.actor, "command", input.entityId, `拒绝：${ticket.detail}`);
        return ticket;
      }

      let status: CommandTicket["status"] = "accepted";
      let detail = "已受理";
      try {
        await ha.callService(input.action, input.entityId, input.params);
        await new Promise((resolve) => setTimeout(resolve, 200));
        const entity = await ha.readBack(input.entityId);
        if (!entity) {
          status = "unconfirmed";
          detail = "回读未找到设备";
        } else {
          context.upsertEntity(entity, "readback");
          if (readBackMatches(entity, input.action, input.params)) {
            status = "confirmed";
            detail = "回读确认";
          } else {
            status = "unconfirmed";
            detail = `回读状态为 ${entity.state}`;
          }
        }
      } catch (error) {
        status = "failed";
        detail = error instanceof Error ? error.message : "执行失败";
      }

      const ticket: CommandTicket = {
        id,
        entityId: input.entityId,
        action: input.action,
        params: input.params,
        requestedBy: input.actor,
        status,
        detail,
        createdAt,
        updatedAt: now()
      };
      store.db.prepare(`
        INSERT INTO commands(id, entity_id, action, params, requested_by, status, detail, created_at, updated_at)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, input.entityId, input.action, JSON.stringify(input.params), input.actor, status, detail, createdAt, ticket.updatedAt);
      store.audit(input.actor, "command", input.entityId, `${status}：${detail}`);
      context.broadcast({ type: "command", ticket });
      return ticket;
    },
    async evaluateRules(entity) {
      const rows = store.db.prepare("SELECT * FROM rules WHERE enabled = 1").all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        const rule: RuleDefinition = {
          id: String(row.id),
          name: String(row.name),
          condition: parseJson(row.condition, { entityId: "", operator: "eq", value: "" }),
          action: parseJson(row.action, { entityId: "", service: "", params: {} }),
          mode: String(row.mode) === "auto" ? "auto" : "suggest",
          enabled: Number(row.enabled) === 1,
          grantedBy: row.granted_by ? String(row.granted_by) : null,
          createdAt: String(row.created_at)
        };
        // 只评估「条件实体就是本次变化实体」的规则，避免别的设备状态
        // 恰好等于条件值时误触发。
        if (entity.id !== rule.condition.entityId) {
          continue;
        }
        if (!conditionMatches(entity, rule.condition)) {
          continue;
        }
        const runId = randomUUID();
        let status = "suggested";
        let detail = `建议：${rule.name}`;
        if (rule.mode === "auto") {
          if (!rule.grantedBy) {
            status = "blocked";
            detail = "自动执行未授权";
          } else {
            const ticket = await context.executeCommand({
              entityId: rule.action.entityId,
              action: rule.action.service,
              params: rule.action.params,
              actor: `rule:${rule.id}`
            });
            status = ticket.status === "failed" ? "error" : "executed";
            detail = `${ticket.status}：${ticket.detail}`;
          }
        }
        store.db.prepare(`
          INSERT INTO rule_runs(id, rule_id, status, detail, created_at) VALUES(?, ?, ?, ?, ?)
        `).run(runId, rule.id, status, detail, now());
        context.broadcast({ type: "rule-run", ruleId: rule.id, status, detail });
      }
    },
    broadcast(payload) {
      const message = JSON.stringify(payload);
      for (const socket of sockets) {
        try {
          socket.send(message);
        } catch {
          sockets.delete(socket);
        }
      }
    },
    addSocket(socket) {
      sockets.add(socket as { send(data: string): void });
    },
    removeSocket(socket) {
      sockets.delete(socket as { send(data: string): void });
    },
    configPath() {
      return join(options.dataDir, "config.json");
    }
  };

  ha.onState((entity) => {
    context.upsertEntity(entity, "ha-event");
    void context.evaluateRules(entity);
    context.broadcast({ type: "entity", entity });
  });

  if (initial.mode === "live") {
    ha.startWebSocket();
  }

  return context;
}
