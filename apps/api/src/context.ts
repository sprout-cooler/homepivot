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
  BackupFileInfo,
  BackupOverview,
  BackupSettings,
  CommandTicket,
  Entity,
  HaSettings,
  LocationSettings,
  NotificationEvent,
  NotificationKind,
  NotificationList,
  RuleCondition,
  RuleDefinition,
  RuleRunStatus,
  RuleTriggerType,
  Scene,
  SceneRun
} from "@homepivot/shared";
import { ruleFromRow } from "./rules.js";
import { aggregateSceneStatus, describeSceneStatus, normalizeSceneInput, sceneFromRow, sceneRunFromRow } from "./scenes.js";
import { buildBackup, importBackup, type BackupImportResult } from "./backup.js";
import {
  computeNextRunAt,
  defaultBackupDirectory,
  deleteBackupFile,
  listBackupFiles,
  normalizeBackupSettings,
  pruneBackups,
  readBackupFile,
  validateBackupDirectory,
  writeBackupFile
} from "./backup-files.js";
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
  /** 最近一次同步 / 自检的时间；null 表示升级后还没执行过任何探测。 */
  probedAt: string | null;
  entityCount: number;
  areaCount: number;
  registryAvailable: boolean;
  registryReason: string | null;
  haVersion: string | null;
  haVersionReason: string | null;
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

export interface BackupConfig extends BackupSettings {
  lastRunAt: string | null;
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
  scenes(): Scene[];
  createScene(input: unknown, actor: string): Scene;
  updateScene(id: string, input: unknown, actor: string): Scene;
  deleteScene(id: string, actor: string): void;
  reorderScenes(ids: string[], actor: string): Scene[];
  runScene(id: string, actor: string): Promise<SceneRun>;
  sceneRuns(limit?: number): SceneRun[];
  notifications(limit?: number): NotificationList;
  markNotificationsRead(actor: string): number;
  clearNotifications(actor: string): void;
  notify(kind: NotificationKind, title: string, detail: string, entityId?: string | null): NotificationEvent;
  backupConfig(): BackupConfig;
  backupOverview(): BackupOverview;
  saveBackupSettings(input: Record<string, unknown>, actor: string): BackupOverview;
  createBackup(kind: "auto" | "manual", actor: string): BackupFileInfo;
  restoreBackup(name: string, actor: string): BackupImportResult;
  deleteBackup(name: string, actor: string): void;
  runDueBackup(now?: Date): BackupFileInfo | null;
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
  if (status === "error") {
    context.notify(
      "rule-error",
      `规则「${rule.name}」执行失败`,
      detail,
      rule.action.entityId
    );
  }
}

const OFFLINE_STATES = new Set(["unavailable", "unknown"]);

const NOT_PROBED_REGISTRY = "尚未执行同步或自检，区域注册表未检测";
const NOT_PROBED_VERSION = "尚未读取 HA 版本";

const DEFAULT_SYNC_STATUS: HaSyncStatus = {
  lastSyncAt: null,
  probedAt: null,
  entityCount: 0,
  areaCount: 0,
  registryAvailable: false,
  registryReason: NOT_PROBED_REGISTRY,
  haVersion: null,
  haVersionReason: NOT_PROBED_VERSION,
  lastError: null
};

const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  schedule: "off",
  intervalHours: 24,
  retention: 7,
  directory: null,
  lastRunAt: null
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
        const version = await ha.fetchVersion();
        for (const entity of entities) {
          context.upsertEntity(entity, "ha-sync");
        }
        const previous = context.syncStatus();
        const probedAt = now();
        mergeSyncStatus({
          lastSyncAt: probedAt,
          probedAt,
          entityCount: entities.length,
          areaCount: registry.available
            ? registry.areas.size
            : new Set(entities.map((entity) => entity.area).filter((area): area is string => Boolean(area))).size,
          registryAvailable: registry.available,
          registryReason: registry.reason,
          haVersion: version.version ?? previous.haVersion,
          haVersionReason: version.version ? null : version.reason
        });
        store.audit("system", "sync", "entities", `同步 ${entities.length} 个实体`);
        logger.info("sync", `同步 ${entities.length} 个实体`, {
          areaCount: registry.available ? registry.areas.size : 0,
          registryAvailable: registry.available,
          registryReason: registry.reason,
          haVersion: version.version
        });
        context.broadcast({ type: "sync", count: entities.length });
        return entities;
      } catch (error) {
        context.recordHaError("sync", error);
        throw error;
      }
    },
    syncStatus() {
      const stored = store.getSetting<Partial<HaSyncStatus>>("haStatus", {});
      return {
        ...DEFAULT_SYNC_STATUS,
        ...stored,
        // 旧版本落盘的空原因不能让面板把「尚未检测」渲染成未知错误。
        registryReason: stored.registryReason ?? (stored.registryAvailable ? null : NOT_PROBED_REGISTRY),
        haVersionReason: stored.haVersionReason ?? (stored.haVersion ? null : NOT_PROBED_VERSION)
      };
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
      if (ok) {
        // 自检通过后立刻做一次全量同步：区域、实体数与 HA 版本一次性补齐，
        // 避免出现「自检通过但区域仍为空」的割裂状态。
        try {
          await context.syncEntities();
        } catch (error) {
          ok = false;
          context.recordHaError("self-check-sync", error);
        }
      }
      if (!ok || settings.mode !== "live") {
        // 连不上时也探测一次注册表与版本，把真实失败原因带回面板。
        const registry = await ha.refreshRegistries();
        const version = await ha.fetchVersion();
        const current = context.syncStatus();
        mergeSyncStatus({
          probedAt: now(),
          areaCount: registry.available ? registry.areas.size : current.areaCount,
          registryAvailable: registry.available,
          registryReason: registry.reason,
          haVersion: version.version ?? current.haVersion,
          haVersionReason: version.version ? null : version.reason
        });
      }
      const report = context.connectionReport();
      logger.info("self-check", "连接自检完成", {
        ok,
        registryAvailable: report.registryAvailable,
        registryReason: report.registryReason,
        haVersion: report.haVersion,
        haVersionReason: report.haVersionReason
      });
      store.audit(actor, "settings", "ha", `连接自检：${ok ? "通过" : "失败"}`);
      return { ok, ...report };
    },
    recordHaError(scope, error) {
      const message = error instanceof Error ? error.message : String(error);
      mergeSyncStatus({ lastError: { scope, message, at: now() } });
      logger.error("ha", message, { scope });
    },
    upsertEntity(entity, source) {
      const previous = store.db.prepare("SELECT state FROM entities WHERE id = ?").get(entity.id) as { state: string } | undefined;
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

      if (!previous) {
        // 首次同步不产生离线/恢复/开锁事件，避免刷屏。
        return;
      }
      const label = entity.area ? `${entity.name}（${entity.area}）` : entity.name;
      const wasOffline = OFFLINE_STATES.has(previous.state);
      const isOffline = OFFLINE_STATES.has(entity.state);
      if (!wasOffline && isOffline) {
        context.notify("device-offline", `${label} 离线`, `${entity.id} 状态变为 ${entity.state}`, entity.id);
      } else if (wasOffline && !isOffline) {
        context.notify("device-online", `${label} 已恢复`, `${entity.id} 状态恢复为 ${entity.state}`, entity.id);
      }
      if (entity.domain === "lock" && entity.state === "unlocked" && previous.state !== "unlocked") {
        context.notify("lock-opened", `${label} 已开启`, `${entity.id} 状态变为 unlocked`, entity.id);
      }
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
        context.notify(
          "command-rejected",
          `命令被拒绝：${input.entityId}`,
          `${ticket.detail}（动作 ${input.action}，操作人 ${input.actor}）`,
          input.entityId
        );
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
    scenes() {
      const rows = store.db.prepare("SELECT * FROM scenes ORDER BY sort_order ASC, created_at ASC").all() as Array<Record<string, unknown>>;
      return rows.map(sceneFromRow);
    },
    createScene(input, actor) {
      const result = normalizeSceneInput(input, (entityId) => Boolean(store.db.prepare("SELECT 1 FROM entities WHERE id = ?").get(entityId)));
      if (!result.ok) {
        throw Object.assign(new Error(result.error), { statusCode: 400, code: "INVALID_INPUT" });
      }
      const row = store.db.prepare("SELECT COALESCE(MAX(sort_order), -1) AS max FROM scenes").get() as { max: number };
      const timestamp = now();
      const scene: Scene = {
        id: randomUUID(),
        name: result.name,
        sortOrder: Number(row.max) + 1,
        actions: result.actions,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      store.db.prepare("INSERT INTO scenes(id, name, sort_order, actions, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)")
        .run(scene.id, scene.name, scene.sortOrder, JSON.stringify(scene.actions), scene.createdAt, scene.updatedAt);
      store.audit(actor, "scene", scene.id, `创建场景「${scene.name}」`);
      context.broadcast({ type: "scenes" });
      return scene;
    },
    updateScene(id, input, actor) {
      const existing = store.db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        throw Object.assign(new Error("场景不存在"), { statusCode: 404, code: "NOT_FOUND" });
      }
      const result = normalizeSceneInput(input, (entityId) => Boolean(store.db.prepare("SELECT 1 FROM entities WHERE id = ?").get(entityId)));
      if (!result.ok) {
        throw Object.assign(new Error(result.error), { statusCode: 400, code: "INVALID_INPUT" });
      }
      const updatedAt = now();
      store.db.prepare("UPDATE scenes SET name = ?, actions = ?, updated_at = ? WHERE id = ?")
        .run(result.name, JSON.stringify(result.actions), updatedAt, id);
      store.audit(actor, "scene", id, `更新场景「${result.name}」`);
      context.broadcast({ type: "scenes" });
      return sceneFromRow({
        ...existing,
        name: result.name,
        actions: JSON.stringify(result.actions),
        updated_at: updatedAt
      });
    },
    deleteScene(id, actor) {
      const existing = store.db.prepare("SELECT name FROM scenes WHERE id = ?").get(id) as { name: string } | undefined;
      if (!existing) {
        throw Object.assign(new Error("场景不存在"), { statusCode: 404, code: "NOT_FOUND" });
      }
      store.db.prepare("DELETE FROM scenes WHERE id = ?").run(id);
      store.audit(actor, "scene", id, `删除场景「${existing.name}」`);
      context.broadcast({ type: "scenes" });
    },
    reorderScenes(ids, actor) {
      if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string")) {
        throw Object.assign(new Error("排序参数不正确"), { statusCode: 400, code: "INVALID_INPUT" });
      }
      const unique = [...new Set(ids)];
      if (unique.length !== ids.length) {
        throw Object.assign(new Error("排序参数包含重复场景"), { statusCode: 400, code: "INVALID_INPUT" });
      }
      const known = new Set(context.scenes().map((scene) => scene.id));
      for (const id of unique) {
        if (!known.has(id)) {
          throw Object.assign(new Error("排序参数包含不存在的场景"), { statusCode: 400, code: "INVALID_INPUT" });
        }
      }
      const updatedAt = now();
      store.transaction(() => {
        unique.forEach((id, index) => {
          store.db.prepare("UPDATE scenes SET sort_order = ?, updated_at = ? WHERE id = ?").run(index, updatedAt, id);
        });
      });
      store.audit(actor, "scene", "order", `调整场景顺序：${unique.join(", ")}`);
      context.broadcast({ type: "scenes" });
      return context.scenes();
    },
    async runScene(id, actor) {
      const existing = store.db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        throw Object.assign(new Error("场景不存在"), { statusCode: 404, code: "NOT_FOUND" });
      }
      const scene = sceneFromRow(existing);
      const results: SceneRun["results"] = [];
      for (const action of scene.actions) {
        const ticket = await context.executeCommand({
          entityId: action.entityId,
          action: action.service,
          params: action.params,
          actor: `scene:${scene.id}`
        });
        results.push({
          entityId: action.entityId,
          service: action.service,
          status: ticket.status,
          detail: ticket.detail,
          ticketId: ticket.id
        });
      }
      const status = aggregateSceneStatus(results);
      const confirmed = results.filter((result) => result.status === "confirmed").length;
      const run: SceneRun = {
        id: randomUUID(),
        sceneId: scene.id,
        sceneName: scene.name,
        status,
        detail: `${describeSceneStatus(status)}（${confirmed}/${results.length} 个动作回读确认）`,
        results,
        createdAt: now()
      };
      store.db.prepare("INSERT INTO scene_runs(id, scene_id, scene_name, status, detail, results, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
        .run(run.id, run.sceneId, run.sceneName, run.status, run.detail, JSON.stringify(run.results), run.createdAt);
      store.audit(actor, "scene", scene.id, `执行场景「${scene.name}」：${run.detail}`);
      context.broadcast({ type: "scene-run", run });
      return run;
    },
    sceneRuns(limit = 20) {
      const size = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 20;
      const rows = store.db.prepare("SELECT * FROM scene_runs ORDER BY created_at DESC LIMIT ?").all(size) as Array<Record<string, unknown>>;
      return rows.map(sceneRunFromRow);
    },
    notifications(limit = 50) {
      const size = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 50;
      const rows = store.db.prepare("SELECT * FROM notifications ORDER BY id DESC LIMIT ?").all(size) as Array<Record<string, unknown>>;
      const unreadRow = store.db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE read_at IS NULL").get() as { count: number };
      const items: NotificationEvent[] = rows.map((row) => ({
        id: Number(row.id),
        kind: String(row.kind) as NotificationKind,
        title: String(row.title),
        detail: String(row.detail),
        entityId: row.entity_id === null ? null : String(row.entity_id),
        createdAt: String(row.created_at),
        readAt: row.read_at === null ? null : String(row.read_at)
      }));
      return { items, unread: Number(unreadRow.count) };
    },
    markNotificationsRead(actor) {
      const info = store.db.prepare("UPDATE notifications SET read_at = ? WHERE read_at IS NULL").run(now());
      if (Number(info.changes) > 0) {
        store.audit(actor, "notification", "all", `标记 ${Number(info.changes)} 条通知为已读`);
      }
      context.broadcast({ type: "notifications-read" });
      return Number(info.changes);
    },
    clearNotifications(actor) {
      store.db.prepare("DELETE FROM notifications").run();
      store.audit(actor, "notification", "all", "清空站内通知");
      context.broadcast({ type: "notifications-cleared" });
    },
    notify(kind, title, detail, entityId = null) {
      const createdAt = now();
      const info = store.db.prepare("INSERT INTO notifications(kind, title, detail, entity_id, created_at) VALUES(?, ?, ?, ?, ?)")
        .run(kind, title, detail, entityId, createdAt);
      // 只保留最近 100 条，避免长期运行无限增长。
      store.db.prepare("DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 100)").run();
      const event: NotificationEvent = {
        id: Number(info.lastInsertRowid),
        kind,
        title,
        detail,
        entityId,
        createdAt,
        readAt: null
      };
      context.broadcast({ type: "notification", notification: event });
      return event;
    },
    backupConfig() {
      return { ...DEFAULT_BACKUP_CONFIG, ...store.getSetting<BackupConfig>("backup", DEFAULT_BACKUP_CONFIG) };
    },
    backupOverview() {
      const config = context.backupConfig();
      const directory = config.directory ?? defaultBackupDirectory(options.dataDir);
      return {
        settings: {
          schedule: config.schedule,
          intervalHours: config.intervalHours,
          retention: config.retention,
          directory: config.directory
        },
        directory,
        lastRunAt: config.lastRunAt,
        nextRunAt: computeNextRunAt(config, config.lastRunAt),
        items: listBackupFiles(directory)
      };
    },
    saveBackupSettings(input, actor) {
      const current = context.backupConfig();
      // 先完成全部校验与可写探针，再落库；失败时保留原配置。
      const base = normalizeBackupSettings(input, current);
      const directory = input.directory === undefined
        ? current.directory
        : String(input.directory ?? "").trim()
          ? validateBackupDirectory(String(input.directory), options.dataDir)
          : null;
      const next: BackupConfig = { ...base, directory, lastRunAt: current.lastRunAt };
      if (next.schedule !== "off" && !next.lastRunAt) {
        next.lastRunAt = now();
      }
      store.setSetting("backup", next);
      store.audit(
        actor,
        "backup",
        "settings",
        `更新备份设置：周期 ${next.schedule}、保留 ${next.retention} 份、目录 ${directory ?? "默认"}`
      );
      logger.info("backup", "备份设置已更新", { schedule: next.schedule, retention: next.retention });
      return context.backupOverview();
    },
    createBackup(kind, actor) {
      const config = context.backupConfig();
      const directory = config.directory ?? defaultBackupDirectory(options.dataDir);
      const bundle = buildBackup(context);
      const file = writeBackupFile(directory, bundle, kind);
      const removed = pruneBackups(directory, config.retention);
      store.audit(
        actor,
        "backup",
        kind,
        `创建${kind === "auto" ? "自动" : "手动"}备份 ${file.name}${removed.length > 0 ? `，清理 ${removed.length} 份旧备份` : ""}`
      );
      logger.info("backup", "备份已创建", { file: file.name, kind, removed: removed.length });
      return file;
    },
    restoreBackup(name, actor) {
      const config = context.backupConfig();
      const directory = config.directory ?? defaultBackupDirectory(options.dataDir);
      const raw = readBackupFile(directory, name);
      const result = importBackup(context, raw, actor);
      store.audit(
        actor,
        "backup",
        "restore",
        `从 ${name} 恢复：账号 ${result.imported.users}、户型 ${result.imported.layouts}、规则 ${result.imported.rules}${result.imported.image ? "、含底图" : ""}`
      );
      logger.warn("backup", "已从备份恢复数据", { file: name });
      return result;
    },
    deleteBackup(name, actor) {
      const config = context.backupConfig();
      const directory = config.directory ?? defaultBackupDirectory(options.dataDir);
      deleteBackupFile(directory, name);
      store.audit(actor, "backup", "delete", `删除备份 ${name}`);
      logger.info("backup", "备份已删除", { file: name });
    },
    runDueBackup(at = new Date()) {
      const config = context.backupConfig();
      if (config.schedule === "off") {
        return null;
      }
      if (!config.lastRunAt) {
        // 首次启用周期备份时从当前时间起算，避免一升级就立刻产出备份。
        store.setSetting("backup", { ...config, lastRunAt: at.toISOString() });
        return null;
      }
      const nextRunAt = computeNextRunAt(config, config.lastRunAt);
      if (!nextRunAt || at.getTime() < Date.parse(nextRunAt)) {
        return null;
      }
      const file = context.createBackup("auto", "system");
      store.setSetting("backup", { ...config, lastRunAt: at.toISOString() });
      return file;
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
