import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { AiGateway, AiGatewayError, createAiProvider, isAiConfigured, listAiProviders, type AiGatewayErrorCode } from "@homepivot/ai-gateway";
import { supportedServices } from "@homepivot/ha-client";
import { hashPassword, verifyPassword } from "@homepivot/domain";
import { validateLayout } from "@homepivot/domain";
import { findRoomOverlaps } from "@homepivot/shared";
import type { AppContext } from "./context.js";
import { createSession, requireAdmin, requireUser, verifyLogin } from "./auth.js";
import { buildBackup, importBackup } from "./backup.js";
import {
  layoutImageDir,
  readLayoutImageMeta,
  removeLayoutImage,
  replaceLayoutImage,
  validateLayoutImagePayload
} from "./layout-image.js";
import type { AiSettings, AuditEvent, CommandTicket, Entity, FloorLayout, LocationSettings, PublicAiSettings, Role, RuleCondition, RuleDefinition, RuleRun, UserAccount } from "@homepivot/shared";
import { insertRuleRow, normalizeConditionGroupsInput, normalizeConditionsInput, normalizeTimeTriggerInput, ruleFromRow } from "./rules.js";
import { checkUpdate } from "./update-check.js";
import { buildDiagnostics } from "./diagnostics.js";
import { APP_VERSION } from "./version.js";

function body(request: { body: unknown }): Record<string, unknown> {
  return (request.body ?? {}) as Record<string, unknown>;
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

function badRequest(code: string, message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400, code });
}

const AI_DRAFT_ERROR_STATUS: Record<AiGatewayErrorCode, number> = {
  AI_NOT_CONFIGURED: 409,
  AI_UNKNOWN_PROVIDER: 400,
  AI_EMPTY_DESCRIPTION: 400,
  AI_REQUEST_FAILED: 502,
  AI_INVALID_RESPONSE: 502,
  AI_INVALID_DRAFT: 400,
  AI_UNKNOWN_ENTITY: 400,
  AI_UNSUPPORTED_SERVICE: 400
};

function publicAiSettings(settings: AiSettings): PublicAiSettings {
  return {
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    model: settings.model,
    configured: isAiConfigured(settings)
  };
}

function aiDraftError(error: unknown): Error {
  if (error instanceof AiGatewayError) {
    return Object.assign(error, {
      statusCode: AI_DRAFT_ERROR_STATUS[error.code],
      code: error.code
    });
  }
  return error instanceof Error ? error : new Error(String(error));
}

function defaultLayout(): FloorLayout {
  return {
    id: "main",
    name: "默认户型",
    image: null,
    imageOpacity: 0.85,
    imageX: 0,
    imageY: 0,
    imageScale: 1,
    width: 1000,
    height: 700,
    scale: null,
    calibration: null,
    rooms: [],
    devices: [],
    wallNodes: [],
    walls: [],
    openings: [],
    furniture: [],
    wallHeightM: 2.7,
    wallThicknessM: 0.12,
    layoutFormat: 4,
    features: ["openings", "furniture", "walls"],
    updatedAt: new Date().toISOString()
  };
}

function normalizeLayout(raw: FloorLayout): FloorLayout {
  return {
    ...raw,
    image: typeof raw.image === "string" && raw.image ? raw.image : null,
    imageOpacity: Number.isFinite(raw.imageOpacity) ? raw.imageOpacity : 0.85,
    imageX: Number.isFinite(raw.imageX) ? raw.imageX : 0,
    imageY: Number.isFinite(raw.imageY) ? raw.imageY : 0,
    imageScale: Number.isFinite(raw.imageScale) ? raw.imageScale : 1,
    calibration: raw.calibration ?? null,
    wallNodes: Array.isArray(raw.wallNodes) ? raw.wallNodes : [],
    walls: Array.isArray(raw.walls) ? raw.walls : [],
    openings: Array.isArray(raw.openings) ? raw.openings : [],
    furniture: Array.isArray(raw.furniture) ? raw.furniture : [],
    wallHeightM: Number.isFinite(raw.wallHeightM) ? raw.wallHeightM : 2.7,
    wallThicknessM: Number.isFinite(raw.wallThicknessM) ? raw.wallThicknessM : 0.12,
    layoutFormat: Number.isFinite(raw.layoutFormat) ? raw.layoutFormat : 1,
    features: Array.isArray(raw.features) ? raw.features.filter((item): item is string => typeof item === "string") : []
  };
}

function toAccount(row: Record<string, unknown>): UserAccount {
  const id = String(row.id);
  return {
    id,
    username: String(row.username),
    role: String(row.role) === "admin" ? "admin" : "member",
    disabled: Number(row.disabled) === 1,
    source: id.startsWith("gateway:") ? "gateway" : "local",
    createdAt: String(row.created_at)
  };
}

function normalizeRole(value: unknown, fallback: Role = "member"): Role {
  if (value === undefined) {
    return fallback;
  }
  if (value !== "admin" && value !== "member") {
    throw badRequest("INVALID_ROLE", "角色只能是 admin 或 member");
  }
  return value;
}

export async function registerRoutes(app: FastifyInstance, context: AppContext): Promise<void> {
  app.get("/api/v1/health", async () => ({
    status: "ok",
    version: APP_VERSION,
    mode: context.settings().mode,
    schemaVersion: context.store.schemaVersion,
    gatewayPrefix: context.options.gatewayPrefix || null
  }));

  // 检查更新：服务端代取 Gitee releases/latest（前端不直连外部，避免 CORS / CSP 放宽）。
  // 契约要求「永远 HTTP 200」——取不到更新源时回 ok:false，前端降级为「请到应用中心更新」。
  app.get("/api/v1/update-check", async () => checkUpdate());

  app.post("/api/v1/auth/init", async (request, reply) => {
    const count = context.store.db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
    if (count.count > 0) {
      return reply.status(409).send({ error: { code: "ALREADY_INITIALIZED", message: "管理员已存在" } });
    }
    const payload = body(request);
    const username = String(payload.username ?? "").trim();
    const password = String(payload.password ?? "");
    if (username.length < 3 || password.length < 8) {
      return reply.status(400).send({ error: { code: "INVALID_INPUT", message: "用户名至少 3 字符，密码至少 8 字符" } });
    }
    const id = randomUUID();
    context.store.db.prepare(`
      INSERT INTO users(id, username, password_hash, role, created_at) VALUES(?, ?, ?, 'admin', ?)
    `).run(id, username, hashPassword(password), new Date().toISOString());
    context.store.audit(username, "auth", "admin", "创建管理员");
    const token = createSession(context, id);
    reply.setCookie("hp_session", token, { path: "/", httpOnly: true, sameSite: "lax" });
    return { id, username, role: "admin" };
  });

  app.post("/api/v1/auth/login", async (request, reply) => {
    const payload = body(request);
    const user = verifyLogin(context, String(payload.username ?? ""), String(payload.password ?? ""));
    if (!user) {
      return reply.status(401).send({ error: { code: "INVALID_CREDENTIALS", message: "账号或密码错误" } });
    }
    const token = createSession(context, user.id);
    reply.setCookie("hp_session", token, { path: "/", httpOnly: true, sameSite: "lax" });
    context.store.audit(user.username, "auth", "session", "登录成功");
    return user;
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? request.headers.cookie?.match(/hp_session=([^;]+)/)?.[1];
    if (token) {
      context.store.db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    }
    reply.clearCookie("hp_session", { path: "/" });
    return { ok: true };
  });

  app.get("/api/v1/auth/me", async (request) => {
    const user = requireUser(context, request);
    return user;
  });

  app.post("/api/v1/auth/password", async (request, reply) => {
    const user = requireUser(context, request);
    const payload = body(request);
    const currentPassword = String(payload.currentPassword ?? "");
    const newPassword = String(payload.newPassword ?? "");
    if (newPassword.length < 8) {
      throw badRequest("INVALID_INPUT", "新密码至少 8 字符");
    }
    const row = context.store.db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string } | undefined;
    if (!row || row.password_hash === "gateway") {
      throw badRequest("GATEWAY_MANAGED", "当前账号由 fnOS 网关统一认证，密码请在 fnOS 中修改");
    }
    if (!verifyPassword(currentPassword, row.password_hash)) {
      throw badRequest("INVALID_CREDENTIALS", "当前密码不正确");
    }
    context.store.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPassword), user.id);
    // 改密后让其他设备上的旧会话全部失效，并给当前浏览器换发新会话。
    context.store.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    const token = createSession(context, user.id);
    reply.setCookie("hp_session", token, { path: "/", httpOnly: true, sameSite: "lax" });
    context.store.audit(user.username, "auth", "password", "修改本人密码");
    return { ok: true };
  });

  app.get("/api/v1/users", async (request) => {
    requireAdmin(context, request);
    const rows = context.store.db.prepare(`
      SELECT id, username, role, disabled, created_at FROM users ORDER BY created_at, username
    `).all() as Array<Record<string, unknown>>;
    return rows.map(toAccount);
  });

  app.post("/api/v1/users", async (request, reply) => {
    const actor = requireAdmin(context, request);
    const payload = body(request);
    const username = String(payload.username ?? "").trim();
    const password = String(payload.password ?? "");
    const role = normalizeRole(payload.role);
    if (username.length < 3) {
      throw badRequest("INVALID_INPUT", "用户名至少 3 字符");
    }
    if (password.length < 8) {
      throw badRequest("INVALID_INPUT", "密码至少 8 字符");
    }
    const existing = context.store.db.prepare("SELECT id FROM users WHERE username = ?").get(username);
    if (existing) {
      return reply.status(409).send({ error: { code: "USERNAME_TAKEN", message: "用户名已存在" } });
    }
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    context.store.db.prepare(`
      INSERT INTO users(id, username, password_hash, role, disabled, created_at) VALUES(?, ?, ?, ?, 0, ?)
    `).run(id, username, hashPassword(password), role, createdAt);
    context.store.audit(actor.username, "user", username, `创建${role === "admin" ? "管理员" : "成员"}账号`);
    return { id, username, role, disabled: false, source: "local", createdAt } satisfies UserAccount;
  });

  app.post("/api/v1/users/:id/password", async (request) => {
    const actor = requireAdmin(context, request);
    const id = (request.params as { id: string }).id;
    const row = context.store.db.prepare("SELECT id, username, password_hash FROM users WHERE id = ?").get(id) as { id: string; username: string; password_hash: string } | undefined;
    if (!row) {
      throw Object.assign(new Error("账号不存在"), { statusCode: 404, code: "USER_NOT_FOUND" });
    }
    if (row.password_hash === "gateway" || id.startsWith("gateway:")) {
      throw badRequest("GATEWAY_MANAGED", "网关账号由 fnOS 统一认证，不能在这里重置密码");
    }
    const password = String(body(request).password ?? "");
    if (password.length < 8) {
      throw badRequest("INVALID_INPUT", "密码至少 8 字符");
    }
    context.store.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), id);
    context.store.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    context.store.audit(actor.username, "user", row.username, "重置成员密码");
    return { ok: true };
  });

  app.patch("/api/v1/users/:id", async (request) => {
    const actor = requireAdmin(context, request);
    const id = (request.params as { id: string }).id;
    const row = context.store.db.prepare(`
      SELECT id, username, role, disabled, created_at FROM users WHERE id = ?
    `).get(id) as { id: string; username: string; role: string; disabled: number; created_at: string } | undefined;
    if (!row) {
      throw Object.assign(new Error("账号不存在"), { statusCode: 404, code: "USER_NOT_FOUND" });
    }
    const payload = body(request);
    const isGateway = id.startsWith("gateway:");
    const currentRole = row.role === "admin" ? "admin" : "member";
    const currentDisabled = Number(row.disabled) === 1;
    const nextRole = normalizeRole(payload.role, currentRole);
    let nextDisabled = currentDisabled;
    if (payload.disabled !== undefined) {
      if (typeof payload.disabled !== "boolean") {
        throw badRequest("INVALID_INPUT", "disabled 必须是布尔值");
      }
      nextDisabled = payload.disabled;
    }
    if (isGateway && nextRole !== currentRole) {
      throw badRequest("GATEWAY_MANAGED", "网关账号的角色由 fnOS 账号权限同步，不能在这里修改");
    }
    if (id === actor.id && (nextRole !== currentRole || nextDisabled)) {
      throw badRequest("SELF_OPERATION", "不能停用或降级当前登录账号");
    }
    context.store.db.prepare("UPDATE users SET role = ?, disabled = ? WHERE id = ?").run(nextRole, nextDisabled ? 1 : 0, id);
    if (nextDisabled && !currentDisabled) {
      context.store.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    }
    const changes: string[] = [];
    if (nextRole !== currentRole) {
      changes.push(`角色改为${nextRole === "admin" ? "管理员" : "成员"}`);
    }
    if (nextDisabled !== currentDisabled) {
      changes.push(nextDisabled ? "停用账号" : "启用账号");
    }
    context.store.audit(actor.username, "user", row.username, changes.join("，") || "更新账号");
    return toAccount({
      id,
      username: row.username,
      role: nextRole,
      disabled: nextDisabled ? 1 : 0,
      created_at: row.created_at
    });
  });

  app.get("/api/v1/settings/ha", async (request) => {
    requireAdmin(context, request);
    const settings = context.settings();
    return {
      url: settings.url,
      mode: settings.mode,
      allowedTargets: settings.allowedTargets,
      configured: Boolean(settings.url && settings.token)
    };
  });

  app.put("/api/v1/settings/ha", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const url = String(payload.url ?? "").trim().replace(/\/$/, "");
    const token = String(payload.token ?? "");
    const mode = payload.mode === "live" ? "live" : "mock";
    const current = context.settings();
    const nextToken = token || current.token;
    if (mode === "live" && (!url || !nextToken)) {
      throw Object.assign(new Error("真实 HA 模式需要地址和令牌"), { statusCode: 400, code: "INVALID_INPUT" });
    }
    context.ha.updateConfig({ url, token: nextToken, mode });
    if (mode === "live") {
      await context.ha.testConnection();
    }
    context.saveSettings({ url, token: nextToken, mode });
    context.store.audit(user.username, "settings", "ha", `更新 HA 配置为 ${mode} 模式`);
    if (mode === "live") {
      // 保存后异步补一次全量同步：区域、HA 版本与实体数立即有值，不必再点自检。
      void context.syncEntities().catch((error) => context.recordHaError("settings-sync", error));
    }
    return { url, mode, configured: Boolean(url && nextToken) };
  });

  /** 连接自检：返回 HA 版本、实体/区域数、最近同步时间、实时通道状态与最近错误。 */
  app.get("/api/v1/settings/ha/status", async (request) => {
    requireAdmin(context, request);
    return context.connectionReport();
  });

  /** 重新自检：主动测试连通性并刷新注册表，面板按钮用。 */
  app.post("/api/v1/settings/ha/self-check", async (request) => {
    const user = requireAdmin(context, request);
    return context.runSelfCheck(user.username);
  });

  /** 诊断包导出：管理员专用，敏感值统一脱敏。 */
  app.get("/api/v1/diagnostics", async (request, reply) => {
    const user = requireAdmin(context, request);
    const report = buildDiagnostics(context, context.logger);
    context.store.audit(user.username, "diagnostics", "export", "导出诊断包");
    const date = report.generatedAt.slice(0, 10).replace(/-/g, "");
    return reply
      .header("Content-Disposition", `attachment; filename="homepivot-diagnostics-${date}.json"`)
      .send(report);
  });

  app.put("/api/v1/settings/security", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const targets = Array.isArray(payload.allowedTargets) ? payload.allowedTargets.map((item) => String(item)) : [];
    context.saveSettings({ allowedTargets: targets });
    context.store.audit(user.username, "settings", "security", `允许目标数量 ${targets.length}`);
    return { allowedTargets: targets };
  });

  app.get("/api/v1/settings/location", async (request) => {
    requireAdmin(context, request);
    const stored = context.store.db.prepare("SELECT value FROM settings WHERE key = 'location'").get();
    const location = context.locationSettings();
    return { ...location, configured: Boolean(stored) };
  });

  app.put("/api/v1/settings/location", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request) as Partial<LocationSettings>;
    let saved: LocationSettings;
    try {
      saved = context.saveLocationSettings(payload);
    } catch (error) {
      throw badRequest("INVALID_LOCATION", error instanceof Error ? error.message : "位置设置无效");
    }
    context.store.audit(
      user.username,
      "settings",
      "location",
      `更新日出日落位置：${saved.latitude},${saved.longitude}（${saved.timezone}）`
    );
    return { ...saved, configured: true };
  });

  app.get("/api/v1/settings/ai", async (request) => {
    requireAdmin(context, request);
    return publicAiSettings(context.aiSettings());
  });

  app.put("/api/v1/settings/ai", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const current = context.aiSettings();
    const provider = payload.provider === undefined ? current.provider : String(payload.provider).trim();
    if (!provider || !listAiProviders().includes(provider)) {
      throw badRequest("INVALID_INPUT", `不支持的模型服务类型：${provider || "（空）"}`);
    }
    const baseUrl = payload.baseUrl === undefined
      ? current.baseUrl
      : String(payload.baseUrl).trim().replace(/\/+$/, "");
    const model = payload.model === undefined ? current.model : String(payload.model).trim();
    // 与 HA 令牌一致：留空表示保持原密钥，密钥只保存在服务端。
    const apiKey = typeof payload.apiKey === "string" && payload.apiKey.trim()
      ? payload.apiKey.trim()
      : current.apiKey;
    const saved = context.saveAiSettings({ provider, baseUrl, model, apiKey });
    context.store.audit(user.username, "settings", "ai", `更新 AI 模型服务：${provider} / ${model || "未填模型"}`);
    return publicAiSettings(saved);
  });

  app.get("/api/v1/entities", async (request) => {
    requireUser(context, request);
    const rows = context.store.db.prepare("SELECT * FROM entities ORDER BY id").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      domain: String(row.domain),
      name: String(row.name),
      area: row.area ? String(row.area) : null,
      state: String(row.state),
      attributes: parseJson(row.attributes, {}),
      updatedAt: String(row.updated_at)
    } satisfies Entity));
  });

  app.post("/api/v1/entities/sync", async (request) => {
    const user = requireAdmin(context, request);
    const entities = await context.syncEntities();
    context.store.audit(user.username, "sync", "entities", `同步 ${entities.length} 个实体`);
    return { count: entities.length };
  });

  app.post("/api/v1/commands", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const ticket = await context.executeCommand({
      entityId: String(payload.entityId ?? ""),
      action: String(payload.action ?? ""),
      params: (payload.params ?? {}) as Record<string, unknown>,
      actor: user.username
    });
    return ticket;
  });

  app.get("/api/v1/commands", async (request) => {
    requireUser(context, request);
    const rows = context.store.db.prepare("SELECT * FROM commands ORDER BY created_at DESC LIMIT 100").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      entityId: String(row.entity_id),
      action: String(row.action),
      params: parseJson(row.params, {}),
      requestedBy: String(row.requested_by),
      status: String(row.status) as CommandTicket["status"],
      detail: String(row.detail),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    } satisfies CommandTicket));
  });

  app.get("/api/v1/layout", async (request) => {
    requireUser(context, request);
    const row = context.store.db.prepare("SELECT data FROM layouts WHERE id = 'main'").get() as { data: string } | undefined;
    const layout = normalizeLayout(row ? parseJson<FloorLayout>(row.data, defaultLayout()) : defaultLayout());
    // 底图是否存在以服务端持久化记录为准，避免前端用过期修订号渲染。
    const meta = readLayoutImageMeta(context);
    if (meta) {
      if (layout.image && layout.image !== meta.revision) {
        // 底图已被替换：旧图的对齐参数与比例标定不再适用，先回到默认状态，待用户重新调整。
        layout.imageX = 0;
        layout.imageY = 0;
        layout.imageScale = 1;
        layout.calibration = null;
        layout.scale = null;
      }
      layout.image = meta.revision;
    } else {
      layout.image = null;
    }
    return layout;
  });

  app.put("/api/v1/layout", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const incomingFeatures = Array.isArray(payload.features)
      ? payload.features.filter((item): item is string => typeof item === "string")
      : [];
    const storedRow = context.store.db.prepare("SELECT data FROM layouts WHERE id = 'main'").get() as { data: string } | undefined;
    const stored = storedRow ? parseJson<FloorLayout | null>(storedRow.data, null) : null;
    const storedOpenings = Array.isArray(stored?.openings) ? stored.openings.length : 0;
    if (storedOpenings > 0 && !incomingFeatures.includes("openings")) {
      // 旧前端不认识 openings，保存时会把门窗静默抹掉；这里直接拒绝，让用户先升级。
      throw Object.assign(
        new Error("当前客户端不支持门窗数据，保存会丢失已有门窗，请升级页面后重试"),
        { statusCode: 409, code: "LAYOUT_FEATURES_MISSING" }
      );
    }
    const storedFurniture = Array.isArray(stored?.furniture) ? stored.furniture.length : 0;
    if (storedFurniture > 0 && !incomingFeatures.includes("furniture")) {
      // 同理：旧前端不认识家具，保存会丢家具。
      throw Object.assign(
        new Error("当前客户端不支持家具数据，保存会丢失已有家具，请升级页面后重试"),
        { statusCode: 409, code: "LAYOUT_FEATURES_MISSING" }
      );
    }
    const storedWalls = Array.isArray(stored?.walls) ? stored.walls.length : 0;
    if (storedWalls > 0 && !incomingFeatures.includes("walls")) {
      // 墙体已独立持久化：旧前端按房间轮廓重建墙，保存会把共享墙图覆盖成各自独立的房间边。
      throw Object.assign(
        new Error("当前客户端不支持墙体模型，保存会破坏已有墙体，请升级页面后重试"),
        { statusCode: 409, code: "LAYOUT_FEATURES_MISSING" }
      );
    }
    const declaredFurniture = incomingFeatures.includes("furniture")
      || (Array.isArray(payload.furniture) && payload.furniture.length > 0);
    const declaredWalls = incomingFeatures.includes("walls")
      || (Array.isArray(payload.walls) && payload.walls.length > 0);
    const layout = (() => {
      try {
        return validateLayout({
          ...payload,
          features: [...new Set([...incomingFeatures, "openings", ...(declaredFurniture ? ["furniture"] : []), ...(declaredWalls ? ["walls"] : [])])],
          layoutFormat: Math.max(declaredWalls ? 4 : declaredFurniture ? 3 : 2, Number.isFinite(payload.layoutFormat) ? Number(payload.layoutFormat) : 0)
        });
      } catch (error) {
        throw badRequest("INVALID_LAYOUT", error instanceof Error ? error.message : "布局数据无效");
      }
    })();
    // 房间重叠会生成互相穿插的墙体，宁可拒绝保存也不能落库。
    const overlaps = findRoomOverlaps(layout.rooms);
    if (overlaps.length > 0) {
      const [one, two] = overlaps[0].names;
      throw Object.assign(
        new Error(`房间「${one}」与「${two}」重叠，请先调整边界，或在 2D 中按住 Shift 选中两处顶点后用「合并顶点」修正`),
        { statusCode: 400, code: "LAYOUT_ROOM_OVERLAP" }
      );
    }
    // 底图修订号只由服务端上传接口产生，这里不信任客户端提交的任意图片引用。
    layout.image = readLayoutImageMeta(context)?.revision ?? null;
    context.store.db.prepare(`
      INSERT INTO layouts(id, name, data, updated_at) VALUES('main', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at
    `).run(layout.name, JSON.stringify(layout), layout.updatedAt);
    // 设备落点删除属于布局变更，审计里点名被移除的实体，便于回溯是谁摘掉了哪个设备。
    const storedDevices = Array.isArray(stored?.devices) ? stored.devices : [];
    const kept = new Set(layout.devices.map((device) => device.entityId));
    const removed = storedDevices
      .map((device) => device.entityId)
      .filter((entityId) => typeof entityId === "string" && !kept.has(entityId));
    const detail = removed.length > 0
      ? `保存 2D 布局（移除设备落点 ${removed.length} 个：${removed.slice(0, 3).join("、")}${removed.length > 3 ? " 等" : ""}）`
      : "保存 2D 布局";
    context.store.audit(user.username, "layout", "main", detail);
    return layout;
  });

  app.get("/api/v1/layout/image", async (request, reply) => {
    requireUser(context, request);
    const meta = readLayoutImageMeta(context);
    if (!meta) {
      return reply.status(404).send({ error: { code: "IMAGE_NOT_FOUND", message: "尚未导入底图" } });
    }
    const file = join(layoutImageDir(context), meta.file);
    if (!existsSync(file)) {
      return reply.status(404).send({ error: { code: "IMAGE_NOT_FOUND", message: "底图文件已丢失，请重新上传" } });
    }
    return reply
      .type(meta.contentType)
      .header("Cache-Control", "private, max-age=0, must-revalidate")
      .header("ETag", `"${meta.revision}"`)
      .send(readFileSync(file));
  });

  app.post("/api/v1/layout/image", { bodyLimit: 8 * 1024 * 1024 }, async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const contentType = String(payload.type ?? "").toLowerCase();
    const encoded = typeof payload.data === "string" ? payload.data : "";
    const parsed = validateLayoutImagePayload(contentType, encoded);
    const meta = replaceLayoutImage(context, parsed.buffer, parsed.contentType, parsed.ext);
    context.store.audit(
      user.username,
      "layout",
      "image",
      `上传 2D 户型底图（${contentType}，${(parsed.buffer.length / 1024).toFixed(0)}KB）`
    );
    return { image: meta.revision, size: meta.size, contentType };
  });

  app.delete("/api/v1/layout/image", async (request) => {
    const user = requireAdmin(context, request);
    if (removeLayoutImage(context)) {
      context.store.audit(user.username, "layout", "image", "删除 2D 户型底图");
    }
    return { ok: true };
  });

  app.get("/api/v1/backup", async (request, reply) => {
    const user = requireAdmin(context, request);
    const bundle = buildBackup(context);
    context.store.audit(user.username, "backup", "export", "导出配置、账号与户型备份");
    const date = bundle.createdAt.slice(0, 10).replace(/-/g, "");
    return reply
      .header("Content-Disposition", `attachment; filename="homepivot-backup-${date}.json"`)
      .send(bundle);
  });

  app.post("/api/v1/backup/import", { bodyLimit: 12 * 1024 * 1024 }, async (request) => {
    const user = requireAdmin(context, request);
    return importBackup(context, body(request), user.username);
  });

  app.get("/api/v1/backups", async (request) => {
    requireAdmin(context, request);
    return context.backupOverview();
  });

  app.put("/api/v1/backups/settings", async (request) => {
    const user = requireAdmin(context, request);
    return context.saveBackupSettings(body(request), user.username);
  });

  app.post("/api/v1/backups", async (request) => {
    const user = requireAdmin(context, request);
    return context.createBackup("manual", user.username);
  });

  app.post("/api/v1/backups/:name/restore", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    if (payload.confirm !== "restore") {
      throw badRequest("CONFIRM_REQUIRED", "恢复备份需要二次确认");
    }
    return context.restoreBackup((request.params as { name: string }).name, user.username);
  });

  app.delete("/api/v1/backups/:name", async (request) => {
    const user = requireAdmin(context, request);
    context.deleteBackup((request.params as { name: string }).name, user.username);
    return { ok: true };
  });

  app.get("/api/v1/rules", async (request) => {
    requireUser(context, request);
    const rows = context.store.db.prepare("SELECT * FROM rules ORDER BY created_at DESC").all() as Array<Record<string, unknown>>;
    return rows.map(ruleFromRow);
  });

  app.post("/api/v1/rules/draft", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const text = typeof payload.text === "string" ? payload.text : "";
    if (!text.trim()) {
      throw badRequest("AI_EMPTY_DESCRIPTION", "请先填写规则描述");
    }
    try {
      // 实体上下文以服务端已同步数据为准，不信任前端传入的实体列表。
      const provider = createAiProvider(context.aiSettings());
      const rows = context.store.db.prepare("SELECT id, domain, name, state FROM entities ORDER BY id").all() as Array<Record<string, unknown>>;
      const gateway = new AiGateway(provider);
      const draft = await gateway.draftRule({ text }, {
        entities: rows.map((row) => ({
          id: String(row.id),
          name: String(row.name),
          domain: String(row.domain),
          state: String(row.state)
        })),
        services: supportedServices()
      });
      context.store.audit(user.username, "rule", "draft", `生成规则草稿：${draft.name}`);
      return draft;
    } catch (error) {
      throw aiDraftError(error);
    }
  });

  app.post("/api/v1/rules", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    let conditions: RuleCondition[] | null = null;
    let conditionGroups: RuleDefinition["conditionGroups"] = undefined;
    let timeTrigger: RuleDefinition["timeTrigger"] = null;
    try {
      conditions = normalizeConditionsInput(payload.conditions);
      if (!conditions && payload.condition !== undefined) {
        conditions = normalizeConditionsInput([payload.condition]);
      }
      conditionGroups = normalizeConditionGroupsInput(payload.conditionGroups) ?? undefined;
      timeTrigger = normalizeTimeTriggerInput(payload.timeTrigger);
    } catch (error) {
      throw badRequest("INVALID_RULE", error instanceof Error ? error.message : "规则条件无效");
    }
    const action = (payload.action ?? {}) as RuleDefinition["action"];
    if (!conditions || !action.entityId || !action.service) {
      throw badRequest("INVALID_INPUT", "规则条件与动作不完整");
    }
    const triggerType = payload.triggerType === "time" || (payload.triggerType === undefined && timeTrigger)
      ? "time"
      : "state";
    if (triggerType === "time" && !timeTrigger) {
      throw badRequest("INVALID_RULE", "时间触发规则需要配置固定时间或日出日落");
    }
    const rule: RuleDefinition = {
      id: randomUUID(),
      name: String(payload.name ?? "未命名规则"),
      condition: conditions[0],
      conditions,
      conditionGroups,
      triggerType,
      timeTrigger: triggerType === "time" ? timeTrigger : null,
      action,
      mode: payload.mode === "auto" ? "auto" : "suggest",
      enabled: payload.enabled === false ? false : true,
      grantedBy: null,
      createdAt: new Date().toISOString()
    };
    insertRuleRow(context.store, rule);
    context.store.audit(
      user.username,
      "rule",
      rule.id,
      triggerType === "time"
        ? `创建时间触发规则（${conditions.length} 个条件），默认仅建议`
        : `创建规则（${conditions.length} 个条件），默认仅建议`
    );
    return rule;
  });

  app.patch("/api/v1/rules/:id", async (request) => {
    const user = requireAdmin(context, request);
    const id = (request.params as { id: string }).id;
    const row = context.store.db.prepare("SELECT * FROM rules WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) {
      throw Object.assign(new Error("规则不存在"), { statusCode: 404, code: "RULE_NOT_FOUND" });
    }
    const payload = body(request);
    if (payload.enabled === undefined) {
      throw badRequest("INVALID_INPUT", "请求体需要 enabled 布尔值");
    }
    if (typeof payload.enabled !== "boolean") {
      throw badRequest("INVALID_INPUT", "enabled 必须是布尔值");
    }
    context.store.db.prepare("UPDATE rules SET enabled = ? WHERE id = ?").run(payload.enabled ? 1 : 0, id);
    context.store.audit(user.username, "rule", id, payload.enabled ? "启用规则" : "停用规则");
    const updated = context.store.db.prepare("SELECT * FROM rules WHERE id = ?").get(id) as Record<string, unknown>;
    return ruleFromRow(updated);
  });

  app.post("/api/v1/rules/:id/grant", async (request) => {
    const user = requireAdmin(context, request);
    const id = (request.params as { id: string }).id;
    context.store.db.prepare("UPDATE rules SET mode = 'auto', granted_by = ? WHERE id = ?").run(user.username, id);
    context.store.audit(user.username, "rule", id, "授权自动执行");
    return { ok: true };
  });

  app.delete("/api/v1/rules/:id", async (request) => {
    const user = requireAdmin(context, request);
    const id = (request.params as { id: string }).id;
    context.store.db.prepare("DELETE FROM rules WHERE id = ?").run(id);
    context.store.audit(user.username, "rule", id, "删除规则");
    return { ok: true };
  });

  app.get("/api/v1/rule-runs", async (request) => {
    requireUser(context, request);
    const rows = context.store.db.prepare("SELECT * FROM rule_runs ORDER BY created_at DESC LIMIT 100").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      ruleId: String(row.rule_id),
      status: String(row.status) as RuleRun["status"],
      detail: String(row.detail),
      trigger: String(row.trigger ?? "state") === "time" ? "time" : "state",
      matchedConditions: parseJson<RuleCondition[]>(row.matched_conditions, []),
      createdAt: String(row.created_at)
    } satisfies RuleRun));
  });

  app.get("/api/v1/scenes", async (request) => {
    requireUser(context, request);
    return context.scenes();
  });

  app.post("/api/v1/scenes", async (request) => {
    const user = requireAdmin(context, request);
    return context.createScene(body(request), user.username);
  });

  app.put("/api/v1/scenes/order", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    if (!Array.isArray(payload.ids)) {
      throw badRequest("INVALID_INPUT", "请求体需要 ids 数组");
    }
    return context.reorderScenes(payload.ids.map((id) => String(id)), user.username);
  });

  app.put("/api/v1/scenes/:id", async (request) => {
    const user = requireAdmin(context, request);
    return context.updateScene((request.params as { id: string }).id, body(request), user.username);
  });

  app.delete("/api/v1/scenes/:id", async (request) => {
    const user = requireAdmin(context, request);
    context.deleteScene((request.params as { id: string }).id, user.username);
    return { ok: true };
  });

  app.post("/api/v1/scenes/:id/run", async (request) => {
    const user = requireAdmin(context, request);
    return context.runScene((request.params as { id: string }).id, user.username);
  });

  app.get("/api/v1/scene-runs", async (request) => {
    requireAdmin(context, request);
    const limit = Number((request.query as { limit?: string }).limit ?? 20);
    return context.sceneRuns(limit);
  });

  app.get("/api/v1/notifications", async (request) => {
    requireUser(context, request);
    const limit = Number((request.query as { limit?: string }).limit ?? 50);
    return context.notifications(limit);
  });

  app.post("/api/v1/notifications/read", async (request) => {
    const user = requireUser(context, request);
    return { marked: context.markNotificationsRead(user.username) };
  });

  app.delete("/api/v1/notifications", async (request) => {
    const user = requireAdmin(context, request);
    context.clearNotifications(user.username);
    return { ok: true };
  });

  app.get("/api/v1/audit", async (request) => {
    requireAdmin(context, request);
    const rows = context.store.db.prepare("SELECT * FROM audit ORDER BY id DESC LIMIT 200").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: Number(row.id),
      actor: String(row.actor),
      action: String(row.action),
      target: String(row.target),
      detail: String(row.detail),
      createdAt: String(row.created_at)
    } satisfies AuditEvent));
  });

  app.post("/api/v1/mock/entities/:id/state", async (request) => {
    requireAdmin(context, request);
    if (context.settings().mode !== "mock") {
      throw Object.assign(new Error("仅模拟模式可用"), { statusCode: 400, code: "INVALID_MODE" });
    }
    const payload = body(request);
    const id = (request.params as { id: string }).id;
    return context.ha.setMockState(id, String(payload.state ?? ""), (payload.attributes ?? {}) as Record<string, unknown>);
  });
}
