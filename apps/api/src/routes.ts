import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { hashPassword, verifyPassword } from "@homepivot/domain";
import { validateLayout } from "@homepivot/domain";
import type { AppContext } from "./context.js";
import { createSession, requireAdmin, requireUser, verifyLogin } from "./auth.js";
import type { AuditEvent, CommandTicket, Entity, FloorLayout, Role, RuleDefinition, RuleRun, UserAccount } from "@homepivot/shared";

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

const MAX_LAYOUT_IMAGE_BYTES = 5 * 1024 * 1024;
const LAYOUT_IMAGE_SETTING = "layoutImage";

const LAYOUT_IMAGE_TYPES: Record<string, { ext: string; matches: (buffer: Buffer) => boolean }> = {
  "image/png": {
    ext: "png",
    matches: (buffer) => buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  },
  "image/jpeg": {
    ext: "jpg",
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  },
  "image/webp": {
    ext: "webp",
    matches: (buffer) => buffer.length >= 12
      && buffer.toString("ascii", 0, 4) === "RIFF"
      && buffer.toString("ascii", 8, 12) === "WEBP"
  }
};

interface LayoutImageMeta {
  file: string;
  contentType: string;
  size: number;
  revision: string;
  updatedAt: string;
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
    rooms: [],
    devices: [],
    updatedAt: new Date().toISOString()
  };
}

function layoutImageDir(context: AppContext): string {
  return join(context.options.dataDir, "layout");
}

function readLayoutImageMeta(context: AppContext): LayoutImageMeta | null {
  return context.store.getSetting<LayoutImageMeta | null>(LAYOUT_IMAGE_SETTING, null) ?? null;
}

function normalizeLayout(raw: FloorLayout): FloorLayout {
  return {
    ...raw,
    image: typeof raw.image === "string" && raw.image ? raw.image : null,
    imageOpacity: Number.isFinite(raw.imageOpacity) ? raw.imageOpacity : 0.85,
    imageX: Number.isFinite(raw.imageX) ? raw.imageX : 0,
    imageY: Number.isFinite(raw.imageY) ? raw.imageY : 0,
    imageScale: Number.isFinite(raw.imageScale) ? raw.imageScale : 1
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
    const layout = normalizeLayout(row ? parseJson<FloorLayout>(row.data, defaultLayout()) : defaultLayout());
    // 底图是否存在以服务端持久化记录为准，避免前端用过期修订号渲染。
    const meta = readLayoutImageMeta(context);
    if (meta) {
      if (layout.image && layout.image !== meta.revision) {
        // 底图已被替换：旧图的对齐参数不再适用，先回到默认位置，待用户调整后保存。
        layout.imageX = 0;
        layout.imageY = 0;
        layout.imageScale = 1;
      }
      layout.image = meta.revision;
    } else {
      layout.image = null;
    }
    return layout;
  });

  app.put("/api/v1/layout", async (request) => {
    const user = requireAdmin(context, request);
    const layout = validateLayout(body(request));
    // 底图修订号只由服务端上传接口产生，这里不信任客户端提交的任意图片引用。
    layout.image = readLayoutImageMeta(context)?.revision ?? null;
    context.store.db.prepare(`
      INSERT INTO layouts(id, name, data, updated_at) VALUES('main', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at
    `).run(layout.name, JSON.stringify(layout), layout.updatedAt);
    context.store.audit(user.username, "layout", "main", "保存 2D 布局");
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
    const definition = LAYOUT_IMAGE_TYPES[contentType];
    if (!definition) {
      throw badRequest("UNSUPPORTED_IMAGE_TYPE", "底图仅支持 PNG / JPEG / WebP 图片");
    }
    const encoded = typeof payload.data === "string" ? payload.data : "";
    const buffer = Buffer.from(encoded, "base64");
    if (buffer.length === 0) {
      throw badRequest("INVALID_IMAGE", "图片内容为空");
    }
    if (buffer.length > MAX_LAYOUT_IMAGE_BYTES) {
      throw badRequest("IMAGE_TOO_LARGE", "底图不能超过 5MB");
    }
    if (!definition.matches(buffer)) {
      throw badRequest("INVALID_IMAGE", "图片内容与声明的类型不符");
    }

    // 固定文件名 + 清理旧扩展名，切换图片格式时不会残留旧文件。
    const dir = layoutImageDir(context);
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir)) {
      if (name.startsWith("floorplan.")) {
        rmSync(join(dir, name), { force: true });
      }
    }
    const file = `floorplan.${definition.ext}`;
    writeFileSync(join(dir, file), buffer);

    const meta: LayoutImageMeta = {
      file,
      contentType,
      size: buffer.length,
      revision: `${Date.now()}-${buffer.length}`,
      updatedAt: new Date().toISOString()
    };
    context.store.setSetting(LAYOUT_IMAGE_SETTING, meta);
    context.store.audit(
      user.username,
      "layout",
      "image",
      `上传 2D 户型底图（${contentType}，${(buffer.length / 1024).toFixed(0)}KB）`
    );
    return { image: meta.revision, size: meta.size, contentType };
  });

  app.delete("/api/v1/layout/image", async (request) => {
    const user = requireAdmin(context, request);
    const meta = readLayoutImageMeta(context);
    if (meta) {
      rmSync(join(layoutImageDir(context), meta.file), { force: true });
      context.store.db.prepare("DELETE FROM settings WHERE key = ?").run(LAYOUT_IMAGE_SETTING);
      context.store.audit(user.username, "layout", "image", "删除 2D 户型底图");
    }
    return { ok: true };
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
