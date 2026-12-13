import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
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

/**
 * 渲染前端入口页，并把 <base href> 改成运行期的前缀。
 *
 * 为什么要改：构建产物里的 <base href="./"> 是相对地址，页面地址一旦没有尾部斜杠
 * （fnOS 的 iframe 地址就是 /app/homepivot），浏览器会把 ./assets/app.js 解析成
 * /app/assets/app.js —— 少一级前缀，资源 404，React 不挂载，页面全白。
 * 注入绝对前缀后，资源地址与 URL 是否带斜杠无关。
 */
function renderIndexHtml(webRoot: string, prefix: string): string {
  const file = join(webRoot, "index.html");
  const html = readFileSync(file, "utf8");
  const baseHref = prefix ? `${prefix}/` : "/";
  if (/<base\s+href="[^"]*"\s*\/?>/i.test(html)) {
    return html.replace(/<base\s+href="[^"]*"\s*\/?>/i, `<base href="${baseHref}" />`);
  }
  return html.replace(/<head>/i, `<head>\n    <base href="${baseHref}" />`);
}

export async function buildApp(context: AppContext): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: true });
  // 前端目录每次构建时解析：允许用 HOMEPIVOT_WEB_DIR 显式指定，也便于测试注入。
  const webRoot = resolveWebRoot();

  /**
   * 自定义 JSON 解析：空 body 时不再抛 Fastify 的
   * 「Body cannot be empty when content-type is set to 'application/json'」，
   * 改为可读的中文错误，前端能直接提示用户而不是看到框架报错。
   */
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, payload, done) => {
    const text = typeof payload === "string" ? payload : "";
    if (text.trim() === "") {
      done(Object.assign(
        new Error("请求体为空：该接口需要 JSON 对象；空 body 时请勿设置 Content-Type: application/json"),
        { statusCode: 400, code: "EMPTY_JSON_BODY" }
      ));
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(Object.assign(
        new Error("请求体不是合法的 JSON"),
        { statusCode: 400, code: "INVALID_JSON_BODY" }
      ));
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : 500;
    const code = typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "INTERNAL_ERROR";
    const message = error instanceof Error ? error.message : String(error);
    const meta = {
      method: request.method,
      path: request.url.split("?")[0],
      statusCode,
      code
    };
    if (statusCode >= 500) {
      context.logger.error("http", message, meta);
    } else {
      context.logger.warn("http", message, meta);
    }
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

  // 入口页由我们自己的处理器返回（需要注入运行期 base 前缀），
  // 必须注册在静态插件之前，否则插件会抢先用原始 index.html 响应。
  if (webRoot) {
    const indexHandler = async (_request: unknown, reply: FastifyReply): Promise<FastifyReply> =>
      reply.type("text/html; charset=utf-8").send(renderIndexHtml(webRoot as string, context.options.gatewayPrefix));
    app.get("/", indexHandler);
    if (context.options.gatewayPrefix) {
      app.get(`${context.options.gatewayPrefix}/`, indexHandler);
    }
  }

  if (webRoot) {
    await app.register(fastifyStatic, {
      root: webRoot,
      prefix: "/",
      decorateReply: true,
      // 入口页交给上面的处理器，静态插件不要再抢着返回原始 index.html。
      index: false
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split("?")[0] ?? "/";
    // 网关前缀下的接口路径（/app/homepivot/api/...）也要按接口处理，
    // 否则未命中的 API 会落进下面的前端兜底，把 index.html 返回给 fetch，
    // 前端按 JSON 解析就报 `Unexpected token '<'`。
    const routePath = context.options.gatewayPrefix && pathname.startsWith(`${context.options.gatewayPrefix}/`)
      ? pathname.slice(context.options.gatewayPrefix.length)
      : pathname;
    if (routePath.startsWith("/api/") || routePath.startsWith("/ws/")) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "接口不存在" } });
    }
    if (!webRoot) {
      const searched = webRootCandidates().join(" | ");
      return reply.status(404).send({
        error: { code: "WEB_NOT_BUILT", message: `前端尚未构建（已查找：${searched}）` }
      });
    }
    // 网关前缀的裸路径（/app/homepivot）重定向到带斜杠版本，
    // 让相对地址与 <base> 解析都落在正确的一级上。
    if (context.options.gatewayPrefix && pathname === context.options.gatewayPrefix) {
      return reply.redirect(`${context.options.gatewayPrefix}/`, 302);
    }
    let relative = pathname;
    if (context.options.gatewayPrefix && relative.startsWith(context.options.gatewayPrefix)) {
      relative = relative.slice(context.options.gatewayPrefix.length) || "/";
    }
    const candidate = relative.replace(/^\/+/, "");
    if (candidate && existsSync(join(webRoot, candidate))) {
      return reply.sendFile(candidate);
    }
    // 带扩展名的请求就是静态资源：找不到就如实 404。
    // 之前这里一律回 index.html，浏览器会把 HTML 当 JS 解析 → 整页白屏且毫无报错线索。
    if (/\.[a-z0-9]{2,5}$/i.test(candidate)) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "静态资源不存在" } });
    }
    return reply
      .type("text/html; charset=utf-8")
      .send(renderIndexHtml(webRoot, context.options.gatewayPrefix));
  });

  return app;
}
