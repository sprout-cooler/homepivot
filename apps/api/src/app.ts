import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { registerRoutes } from "./routes.js";
import { requireUser } from "./auth.js";
import type { AppContext } from "./context.js";

/**
 * 定位前端静态目录。
 *
 * 同一份服务端代码会跑在不同目录布局下，路径不能写死：
 * · 本地开发：apps/api/src/app.ts → apps/web/dist
 * · FPK 镜像：/app/server/app.ts       → /app/web（构建时 dist 内容被直接放进 web/）
 * · 独立镜像：/app/apps/api/src/app.ts → /app/apps/web/dist
 * 命中规则是「目录下必须有 index.html」，否则不认。
 */
const webRootCandidates = (): string[] => {
  return [
    process.env.HOMEPIVOT_WEB_DIR ?? "",
    fileURLToPath(new URL("../../web/dist", import.meta.url)),
    fileURLToPath(new URL("../../web", import.meta.url)),
    fileURLToPath(new URL("../web", import.meta.url)),
    join(process.cwd(), "web", "dist"),
    join(process.cwd(), "web")
  ].filter((item) => item.length > 0);
};

function resolveWebRoot(): string | null {
  for (const dir of webRootCandidates()) {
    if (existsSync(join(dir, "index.html"))) {
      return dir;
    }
  }
  return null;
}

export async function buildApp(context: AppContext): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: true });
  // 前端目录每次构建时解析：允许用 HOMEPIVOT_WEB_DIR 显式指定，也便于测试注入。
  const webRoot = resolveWebRoot();

  app.setErrorHandler((error, _request, reply) => {
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : 500;
    const code = typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "INTERNAL_ERROR";
    const message = error instanceof Error ? error.message : String(error);
    reply.status(statusCode).send({ error: { code, message } });
  });

  await app.register(cookie);
  await app.register(websocket);

  const registerRouteSet = async (instance: FastifyInstance): Promise<void> => {
    await registerRoutes(instance, context);
    instance.get("/ws/events", { websocket: true }, (socket, request) => {
      try {
        requireUser(context, request);
      } catch {
        // 未登录或会话失效：不把连接放进广播集合，直接回错误帧并关闭。
        socket.send(JSON.stringify({ type: "error", code: "UNAUTHORIZED", message: "未登录或会话已失效" }));
        socket.close(4401, "unauthorized");
        return;
      }
      context.addSocket(socket);
      socket.send(JSON.stringify({ type: "ready" }));
      const remove = (): void => context.removeSocket(socket);
      socket.once("close", remove);
      socket.once("error", remove);
    });
  };

  await app.register(registerRouteSet);
  if (context.options.gatewayPrefix) {
    await app.register(registerRouteSet, { prefix: context.options.gatewayPrefix });
  }

  if (webRoot) {
    await app.register(fastifyStatic, {
      root: webRoot,
      prefix: "/",
      decorateReply: true
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split("?")[0] ?? "/";
    if (pathname.startsWith("/api/") || pathname.startsWith("/ws/")) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "接口不存在" } });
    }
    if (!webRoot) {
      const searched = webRootCandidates().join(" | ");
      return reply.status(404).send({
        error: { code: "WEB_NOT_BUILT", message: `前端尚未构建（已查找：${searched}）` }
      });
    }
    let relative = pathname;
    if (context.options.gatewayPrefix && relative.startsWith(context.options.gatewayPrefix)) {
      relative = relative.slice(context.options.gatewayPrefix.length) || "/";
    }
    const candidate = relative.replace(/^\/+/, "");
    if (candidate && existsSync(join(webRoot, candidate))) {
      return reply.sendFile(candidate);
    }
    return reply.sendFile("index.html");
  });

  return app;
}
