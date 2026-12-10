import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { AppContext } from "./context.js";
import type { AuthUser, Role } from "@homepivot/shared";
import { newToken, verifyPassword } from "@homepivot/domain";

function cookieValue(request: FastifyRequest, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function currentUser(context: AppContext, request: FastifyRequest): AuthUser | null {
  const trimUsername = request.headers["x-trim-username"];
  if (context.options.gatewayMode && typeof trimUsername === "string" && trimUsername.length > 0) {
    const username = trimUsername;
    const role: Role = request.headers["x-trim-isadmin"] === "true" ? "admin" : "member";
    const id = `gateway:${username}`;
    const existing = context.store.db.prepare("SELECT id, username, role, disabled FROM users WHERE id = ?").get(id) as { id: string; username: string; role: string; disabled: number } | undefined;
    if (!existing) {
      context.store.db.prepare(`
        INSERT INTO users(id, username, password_hash, role, disabled, created_at) VALUES(?, ?, ?, ?, 0, ?)
      `).run(id, username, "gateway", role, new Date().toISOString());
    } else {
      // 网关身份的头信息是唯一角色来源；停用状态由管理员在账号页维护，
      // 不能在每次请求时被覆盖。
      if (Number(existing.disabled) === 1) {
        return null;
      }
      context.store.db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
    }
    return { id, username, role, source: "gateway" };
  }

  const bearer = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer ?? cookieValue(request, "hp_session");
  if (!token) {
    return null;
  }
  const session = context.store.db.prepare(`
    SELECT user_id, expires_at FROM sessions WHERE token = ?
  `).get(token) as { user_id: string; expires_at: number } | undefined;
  if (!session || session.expires_at < Date.now()) {
    return null;
  }
  const user = context.store.db.prepare(`
    SELECT id, username, role, disabled FROM users WHERE id = ?
  `).get(session.user_id) as { id: string; username: string; role: string; disabled: number } | undefined;
  if (!user || Number(user.disabled) === 1) {
    return null;
  }
  return { id: user.id, username: user.username, role: user.role as Role, source: "session" };
}

export function requireUser(context: AppContext, request: FastifyRequest): AuthUser {
  const user = currentUser(context, request);
  if (!user) {
    throw Object.assign(new Error("未登录"), { statusCode: 401, code: "UNAUTHORIZED" });
  }
  return user;
}

export function requireAdmin(context: AppContext, request: FastifyRequest): AuthUser {
  const user = requireUser(context, request);
  if (user.role !== "admin") {
    throw Object.assign(new Error("需要管理员权限"), { statusCode: 403, code: "FORBIDDEN" });
  }
  return user;
}

export function createSession(context: AppContext, userId: string): string {
  const token = newToken();
  context.store.db.prepare(`
    INSERT INTO sessions(token, user_id, expires_at) VALUES(?, ?, ?)
  `).run(token, userId, Date.now() + 8 * 60 * 60 * 1000);
  return token;
}

export function verifyLogin(context: AppContext, username: string, password: string): AuthUser | null {
  const row = context.store.db.prepare(`
    SELECT id, username, password_hash, role, disabled FROM users WHERE username = ?
  `).get(username) as { id: string; username: string; password_hash: string; role: string; disabled: number } | undefined;
  if (!row || row.password_hash === "gateway" || Number(row.disabled) === 1) {
    return null;
  }
  const [salt, expected] = row.password_hash.split(":");
  if (!salt || !expected || !verifyPassword(password, row.password_hash)) {
    return null;
  }
  void randomUUID();
  return { id: row.id, username: row.username, role: row.role as Role, source: "session" };
}
