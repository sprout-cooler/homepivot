import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Store } from "@homepivot/storage";
import { HaClient, actionDescriptor } from "@homepivot/ha-client";
import type { HaClientOptions, HaSocketState } from "@homepivot/ha-client";
import {
  conditionMatches,
  DEFAULT_LOCATION,
  describeTimeTrigger,
  effectiveRuleConditions,
  newToken,
  readBackMatches,
  timeTriggerDue,
  validateLocationSettings
} from "@homepivot/domain";
import type {
  AiSettings,
  CommandTicket,
  Entity,
  HaSettings,
  LocationSettings,
  RuleCondition,
  RuleDefinition,
  RuleRunStatus,
  RuleTriggerType
} from "@homepivot/shared";
import { ruleFromRow } from "./rules.js";
import { StructuredLogger } from "./logger.js";
import { APP_VERSION } from "./version.js";

export interface AppOptions {
  dataDir: string;
  gatewayMode: boolean;
  gatewayPrefix: string;
  socketPath: string;
  /** 允许测试覆盖 HA WebSocket 实现与重连节奏。 */
  haClientOptions?: HaClientOptions;
  logger?: StructuredLogger;
}

export interface HaErrorRecord {
  scope: string;
  message: string;
  at: string;
}

/** 最近一次同步与区域解析结果；持久化在 settings.haStatus，重启后仍可查看。 */
export interface HaSyncStatus {
  lastSyncAt: string | null;
  entityCount: number;
  areaCount: number;
  registryAvailable: boolean;
  registryReason: string | null;
  haVersion: string | null;
  lastError: HaErrorRecord | null;
}

export interface HaConnectionReport extends HaSyncStatus {
  appVersion: string;
  mode: "live" | "mock";
  configured: boolean;
  /** 只保留协议与主机端口，绝不带出令牌或查询参数。 */
  url: string | null;
  socket: HaSocketState;
}

export interface HaSelfCheckReport extends HaConnectionReport {
  ok: boolean;
}

export interface AppContext {
  store: Store;
  ha: HaClient;
  logger: StructuredLogger;
  options: AppOptions;
  settings(): HaSettings;
  saveSettings(patch: Partial<HaSettings>): HaSettings;
  aiSettings(): AiSettings;
  saveAiSettings(patch: Partial<AiSettings>): AiSettings;
  locationSettings(): LocationSettings;
  saveLocationSettings(patch: Partial<LocationSettings>): LocationSettings;
  syncEntities(): Promise<Entity[]>;
  syncStatus(): HaSyncStatus;
  connectionReport(): HaConnectionReport;
  runSelfCheck(actor: string): Promise<HaSelfCheckReport>;
  recordHaError(scope: string, error: unknown): void;
  upsertEntity(entity: Entity, source: string): void;
  executeCommand(input: { entityId: string; action: string; params: Record<string, unknown>; actor: string }): Promise<CommandTicket>;
  evaluateRules(entity: Entity): Promise<void>;
  evaluateTimeRules(now?: Date): Promise<void>;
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

function readEntity(store: Store, id: string): Entity | null {
  const row = store.db.prepare("SELECT * FROM entities WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  if (!row) {
    return null;
  }
  return {
    id: String(row.id),
    domain: String(row.domain),
    name: String(row.name),
    area: row.area ? String(row.area) : null,
    state: String(row.state),
    attributes: parseJson(row.attributes, {}),
    updatedAt: String(row.updated_at)
  };
}

const OPERATOR_LABELS: Record<RuleCondition["operator"], string> = {
  eq: "等于",
  neq: "不等于",
  gt: "大于",
  lt: "小于"
};

function describeCondition(condition: RuleCondition): string {
  return `${condition.entityId} ${OPERATOR_LABELS[condition.operator] ?? condition.operator} ${String(condition.value)}`;
}

function describeMatched(matched: RuleCondition[]): string {
  return matched.length > 0
    ? `命中条件：${matched.map(describeCondition).join("；")}`
    : "无实体条件";
}

async function recordRuleRun(
  context: AppContext,
  rule: RuleDefinition,
  input: {
    trigger: RuleTriggerType;
    matched: RuleCondition[];
    slot?: string | null;
    note?: string;
  }
): Promise<void> {
  if (input.slot) {
    const existing = context.store.db.prepare("SELECT id FROM rule_runs WHERE rule_id = ? AND slot = ?")
      .get(rule.id, input.slot);
    if (existing) {
      return;
    }
  }
  const runId = randomUUID();
  const createdAt = now();
  let status: RuleRunStatus = "suggested";
  let detail = `${input.note ? `${input.note}；` : ""}${describeMatched(input.matched)}；建议：${rule.name}`;
  if (input.note?.includes("条件未全部满足")) {
    status = "skipped";
  } else if (rule.mode === "auto") {
    if (!rule.grantedBy) {
      status = "blocked";
      detail = `${input.note ? `${input.note}；` : ""}${describeMatched(input.matched)}；自动执行未授权`;
    } else {
      const ticket = await context.executeCommand({
        entityId: rule.action.entityId,
        action: rule.action.service,
        params: rule.action.params,
        actor: `rule:${rule.id}`
      });
      status = ticket.status === "failed" ? "error" : "executed";
      detail = `${input.note ? `${input.note}；` : ""}${describeMatched(input.matched)}；${ticket.status}：${ticket.detail}`;
    }
  }
  context.store.db.prepare(`
    INSERT INTO rule_runs(id, rule_id, status, detail, trigger, matched_conditions, slot, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    rule.id,
    status,
    detail,
    input.trigger,
    JSON.stringify(input.matched),
    input.slot ?? null,
    createdAt
  );
  context.broadcast({
    type: "rule-run",
    ruleId: rule.id,
    status,
    detail,
    trigger: input.trigger,
    matchedConditions: input.matched
  });
}

const DEFAULT_SYNC_STATUS: HaSyncStatus = {
  lastSyncAt: null,
  entityCount: 0,
  areaCount: 0,
  registryAvailable: false,
  registryReason: null,
  haVersion: null,
  lastError: null
};

function safeHost(raw: string): string | null {
  if (!raw) {
    return null;
  }
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "[invalid-url]";
  }
}

export function createContext(options: AppOptions): AppContext {
  const store = new Store(options.dataDir);
  const logger = options.logger ?? new StructuredLogger({ dir: join(options.dataDir, "logs") });
  const initial = store.getSetting<HaSettings>("ha", {
    url: process.env.HA_URL ?? "",
    token: process.env.HA_TOKEN ?? "",
    mode: process.env.HA_MODE === "live" ? "live" : "mock",
    allowedTargets: []
  });
  let ha = new HaClient(initial, options.haClientOptions);
  const defaultAiSettings: AiSettings = {
    provider: "openai-compatible",
    baseUrl: "",
    apiKey: "",
    model: ""
  };
  const initialLocation = store.getSetting<LocationSettings>("location", DEFAULT_LOCATION);

  const sockets = new Set<{ send(data: string): void }>();

  const mergeSyncStatus = (patch: Partial<HaSyncStatus>): HaSyncStatus => {
    const current = store.getSetting<HaSyncStatus>("haStatus", DEFAULT_SYNC_STATUS);
    const next: HaSyncStatus = { ...DEFAULT_SYNC_STATUS, ...current, ...patch };
    store.setSetting("haStatus", next);
    return next;
  };

  const context: AppContext = {
    store,
    get ha() {
      return ha;
    },
    logger,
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
      // 只有连接相关字段变化才重建实时通道；保存白名单不应打断已建立的连接。
      if (next.url !== current.url || next.token !== current.token || next.mode !== current.mode) {
        ha.updateConfig(next);
        if (next.mode === "live") {
          ha.startWebSocket();
        }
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
    locationSettings() {
      return store.getSetting<LocationSettings>("location", initialLocation);
    },
    saveLocationSettings(patch) {
      const current = context.locationSettings();
      const next = validateLocationSettings({
        latitude: patch.latitude ?? current.latitude,
        longitude: patch.longitude ?? current.longitude,
        timezone: patch.timezone ?? current.timezone
      });
      store.setSetting("location", next);
      return next;
    },
    async syncEntities() {
      try {
        // 先刷新注册表再拉状态，这样本批实体可以直接带上区域名称。
        const registry = await ha.refreshRegistries();
        const entities = await ha.fetchStates();
        const haVersion = await ha.fetchVersion();
        for (const entity of entities) {
          context.upsertEntity(entity, "ha-sync");
        }
        const previous = context.syncStatus();
        mergeSyncStatus({
          lastSyncAt: now(),
          entityCount: entities.length,
          areaCount: registry.available
            ? registry.areas.size
            : new Set(entities.map((entity) => entity.area).filter((area): area is string => Boolean(area))).size,
          registryAvailable: registry.available,
          registryReason: registry.reason,
          haVersion: haVersion ?? previous.haVersion
        });
        store.audit("system", "sync", "entities", `同步 ${entities.length} 个实体`);
        logger.info("sync", `同步 ${entities.length} 个实体`, {
          areaCount: registry.available ? registry.areas.size : 0,
          registryAvailable: registry.available
        });
        context.broadcast({ type: "sync", count: entities.length });
        return entities;
      } catch (error) {
        context.recordHaError("sync", error);
        throw error;
      }
    },
    syncStatus() {
      const status = store.getSetting<HaSyncStatus>("haStatus", DEFAULT_SYNC_STATUS);
      return { ...DEFAULT_SYNC_STATUS, ...status };
    },
    connectionReport() {
      const settings = context.settings();
      const status = context.syncStatus();
      const row = store.db.prepare("SELECT COUNT(*) AS count FROM entities").get() as { count: number };
      return {
        ...status,
        appVersion: APP_VERSION,
        entityCount: Number(row.count ?? status.entityCount),
        mode: settings.mode,
        configured: Boolean(settings.url && settings.token),
        url: safeHost(settings.url),
        socket: ha.socketState()
      };
    },
    async runSelfCheck(actor) {
      const settings = context.settings();
      let ok = true;
      if (settings.mode === "live") {
        try {
          await ha.testConnection();
        } catch (error) {
          ok = false;
          context.recordHaError("self-check", error);
        }
      }
      const registry = await ha.refreshRegistries();
      const haVersion = await ha.fetchVersion();
      mergeSyncStatus({
        areaCount: registry.available ? registry.areas.size : context.syncStatus().areaCount,
        registryAvailable: registry.available,
        registryReason: registry.reason,
        haVersion: haVersion ?? context.syncStatus().haVersion
      });
      logger.info("self-check", "连接自检完成", { ok, registryAvailable: registry.available });
      store.audit(actor, "settings", "ha", `连接自检：${ok ? "通过" : "失败"}`);
      return { ok, ...context.connectionReport() };
    },
    recordHaError(scope, error) {
      const message = error instanceof Error ? error.message : String(error);
      mergeSyncStatus({ lastError: { scope, message, at: now() } });
      logger.error("ha", message, { scope });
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
        const rule = ruleFromRow(row);
        // 时间触发规则只由调度器评估，避免与实时状态变化互相干扰。
        if ((rule.triggerType ?? "state") !== "state") {
          continue;
        }
        const conditions = effectiveRuleConditions(rule);
        // 只评估「至少有一个条件实体就是本次变化实体」的规则，
        // 避免别的设备状态恰好等于条件值时误触发。
        if (!conditions.some((condition) => condition.entityId === entity.id)) {
          continue;
        }
        const states = new Map<string, Entity | null>();
        for (const condition of conditions) {
          if (!states.has(condition.entityId)) {
            states.set(condition.entityId, readEntity(store, condition.entityId));
          }
        }
        const matched = conditions.filter((condition) => conditionMatches(states.get(condition.entityId) ?? null, condition));
        if (matched.length !== conditions.length) {
          continue;
        }
        await recordRuleRun(context, rule, { trigger: "state", matched });
      }
    },
    async evaluateTimeRules(at = new Date()) {
      const location = context.locationSettings();
      const rows = store.db.prepare("SELECT * FROM rules WHERE enabled = 1").all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        const rule = ruleFromRow(row);
        if (rule.triggerType !== "time" || !rule.timeTrigger) {
          continue;
        }
        const due = timeTriggerDue(rule.timeTrigger, at, location);
        if (!due.due || !due.slot) {
          continue;
        }
        const note = `定时触发（${describeTimeTrigger(rule.timeTrigger)}）`;
        const conditions = effectiveRuleConditions(rule);
        if (conditions.length > 0) {
          const states = new Map<string, Entity | null>();
          for (const condition of conditions) {
            if (!states.has(condition.entityId)) {
              states.set(condition.entityId, readEntity(store, condition.entityId));
            }
          }
          const matched = conditions.filter((condition) => conditionMatches(states.get(condition.entityId) ?? null, condition));
          if (matched.length !== conditions.length) {
            await recordRuleRun(context, rule, {
              trigger: "time",
              matched,
              slot: due.slot,
              note: `${note}条件未全部满足`
            });
            continue;
          }
          await recordRuleRun(context, rule, { trigger: "time", matched, slot: due.slot, note });
          continue;
        }
        await recordRuleRun(context, rule, { trigger: "time", matched: [], slot: due.slot, note });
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

  // 重连成功后补拉一次全量：HA 重启期间的离线变化与新增实体都能补齐。
  ha.onReconnect(() => {
    logger.info("ws", "实时通道已重连，开始全量补齐");
    void context.syncEntities().catch((error) => {
      context.recordHaError("resync", error);
    });
  });

  if (initial.mode === "live") {
    ha.startWebSocket();
  }

  return context;
}

/**
 * 启动时间触发调度器。
 *
 * 30 秒轮询一次，到期判断与去重都在 evaluateTimeRules 内完成；定时器 unref，
 * 不阻止进程退出，测试也可以直接调用 evaluateTimeRules 注入固定时间。
 */
export function startRuleScheduler(context: AppContext, intervalMs = 30_000): () => void {
  const tick = (): void => {
    void context.evaluateTimeRules().catch((error) => {
      console.error("[homepivot] 时间触发规则评估失败：", error instanceof Error ? error.message : error);
    });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
