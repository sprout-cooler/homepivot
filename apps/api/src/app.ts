import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { registerRoutes } from "./routes.js";
import type { AppContext } from "./context.js";

const webDist = fileURLToPath(new URL("../../web/dist", import.meta.url));

export async function buildApp(context: AppContext): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: true });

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
    instance.get("/ws/events", { websocket: true }, (socket) => {
      context.addSocket(socket);
      socket.send(JSON.stringify({ type: "ready" }));
    });
  };

  await app.register(registerRouteSet);
  if (context.options.gatewayPrefix) {
    await app.register(registerRouteSet, { prefix: context.options.gatewayPrefix });
  }

  if (existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: "/",
      decorateReply: true
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split("?")[0] ?? "/";
    if (pathname.startsWith("/api/") || pathname.startsWith("/ws/")) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "接口不存在" } });
    }
    if (!existsSync(webDist)) {
      return reply.status(404).send({ error: { code: "WEB_NOT_BUILT", message: "前端尚未构建" } });
    }
    let relative = pathname;
    if (context.options.gatewayPrefix && relative.startsWith(context.options.gatewayPrefix)) {
      relative = relative.slice(context.options.gatewayPrefix.length) || "/";
    }
    const candidate = relative.replace(/^\/+/, "");
    if (candidate && existsSync(`${webDist}/${candidate}`)) {
      return reply.sendFile(candidate);
    }
    return reply.sendFile("index.html");
  });

  return app;
}
