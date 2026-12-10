import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { hashPassword } from "@homepivot/domain";
import { validateLayout } from "@homepivot/domain";
import type { AppContext } from "./context.js";
import { createSession, requireAdmin, requireUser, verifyLogin } from "./auth.js";
import type { AuditEvent, CommandTicket, Entity, FloorLayout, RuleDefinition, RuleRun } from "@homepivot/shared";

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

export async function registerRoutes(app: FastifyInstance, context: AppContext): Promise<void> {
  app.get("/api/v1/health", async () => ({
    status: "ok",
    mode: context.settings().mode,
    gatewayPrefix: context.options.gatewayPrefix || null
  }));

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
    requireAdmin(context, request);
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
    context.store.audit("admin", "settings", "ha", `更新 HA 配置为 ${mode} 模式`);
    return { url, mode, configured: Boolean(url && nextToken) };
  });

  app.put("/api/v1/settings/security", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const targets = Array.isArray(payload.allowedTargets) ? payload.allowedTargets.map((item) => String(item)) : [];
    context.saveSettings({ allowedTargets: targets });
    context.store.audit(user.username, "settings", "security", `允许目标数量 ${targets.length}`);
    return { allowedTargets: targets };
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
    if (!row) {
      return {
        id: "main",
        name: "默认户型",
        image: null,
        width: 1000,
        height: 700,
        scale: null,
        rooms: [],
        devices: [],
        updatedAt: new Date().toISOString()
      } satisfies FloorLayout;
    }
    return parseJson<FloorLayout>(row.data, { id: "main", name: "默认户型", image: null, width: 1000, height: 700, scale: null, rooms: [], devices: [], updatedAt: new Date().toISOString() });
  });

  app.put("/api/v1/layout", async (request) => {
    const user = requireAdmin(context, request);
    const layout = validateLayout(body(request));
    context.store.db.prepare(`
      INSERT INTO layouts(id, name, data, updated_at) VALUES('main', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at
    `).run(layout.name, JSON.stringify(layout), layout.updatedAt);
    context.store.audit(user.username, "layout", "main", "保存 2D 布局");
    return layout;
  });

  app.get("/api/v1/rules", async (request) => {
    requireUser(context, request);
    const rows = context.store.db.prepare("SELECT * FROM rules ORDER BY created_at DESC").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      condition: parseJson(row.condition, { entityId: "", operator: "eq", value: "" }),
      action: parseJson(row.action, { entityId: "", service: "", params: {} }),
      mode: String(row.mode) === "auto" ? "auto" : "suggest",
      enabled: Number(row.enabled) === 1,
      grantedBy: row.granted_by ? String(row.granted_by) : null,
      createdAt: String(row.created_at)
    } satisfies RuleDefinition));
  });

  app.post("/api/v1/rules", async (request) => {
    const user = requireAdmin(context, request);
    const payload = body(request);
    const condition = (payload.condition ?? {}) as RuleDefinition["condition"];
    const action = (payload.action ?? {}) as RuleDefinition["action"];
    if (!condition.entityId || !action.entityId || !action.service) {
      throw Object.assign(new Error("规则条件与动作不完整"), { statusCode: 400, code: "INVALID_INPUT" });
    }
    const rule: RuleDefinition = {
      id: randomUUID(),
      name: String(payload.name ?? "未命名规则"),
      condition,
      action,
      mode: payload.mode === "auto" ? "auto" : "suggest",
      enabled: payload.enabled === false ? false : true,
      grantedBy: null,
      createdAt: new Date().toISOString()
    };
    context.store.db.prepare(`
      INSERT INTO rules(id, name, condition, action, mode, enabled, granted_by, created_at)
      VALUES(?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(rule.id, rule.name, JSON.stringify(rule.condition), JSON.stringify(rule.action), rule.mode, rule.enabled ? 1 : 0, rule.createdAt);
    context.store.audit(user.username, "rule", rule.id, "创建规则，默认仅建议");
    return rule;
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
      createdAt: String(row.created_at)
    } satisfies RuleRun));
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
