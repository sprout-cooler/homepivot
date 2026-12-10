import http from "node:http";
import net from "node:net";

const listenPort = Number(process.env.FAKE_GATEWAY_PORT ?? 8788);
const targetPort = Number(process.env.HOMEPIVOT_PORT ?? 8787);

/**
 * Git Bash（MSYS）会把形如 `/app/homepivot` 的环境变量值转换成 Windows 路径，
 * 例如 `E:/.../PortableGit/app/homepivot`，导致前缀匹配全部失效。
 * 这里做一次还原，保证在 Git Bash 与 cmd 下行为一致。
 */
function normalizePrefix(value) {
  const raw = (value ?? "").replace(/\\/g, "/").trim();
  if (!raw) {
    return "";
  }
  const index = raw.lastIndexOf("/app/");
  if (index >= 0 && /^[A-Za-z]:/.test(raw)) {
    return raw.slice(index);
  }
  return raw;
}

const prefix = normalizePrefix(process.env.HOMEPIVOT_GATEWAY_PREFIX ?? "/app/homepivot");

const server = http.createServer((req, res) => {
  const path = (req.url ?? "/").startsWith(prefix) ? (req.url ?? "/").slice(prefix.length) || "/" : req.url;
  const proxy = http.request({
    host: "127.0.0.1",
    port: targetPort,
    method: req.method,
    path,
    headers: {
      ...req.headers,
      host: `127.0.0.1:${targetPort}`,
      "x-trim-username": process.env.FAKE_GATEWAY_USER ?? "admin",
      "x-trim-isadmin": process.env.FAKE_GATEWAY_ADMIN ?? "true",
      "x-trim-userid": process.env.FAKE_GATEWAY_UID ?? "1000"
    }
  }, (response) => {
    res.writeHead(response.statusCode ?? 200, response.headers);
    response.pipe(res);
  });
  proxy.on("error", (error) => {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { code: "GATEWAY_ERROR", message: error.message } }));
  });
  req.pipe(proxy);
});

// WebSocket 升级走裸 TCP 隧道：Node 的 http 模块没有 http.connect，
// 用 net.connect 才能把升级请求原样转发给上游。
server.on("upgrade", (req, socket) => {
  const rawPath = req.url ?? "/";
  const path = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length) || "/" : rawPath;
  const target = net.connect(targetPort, "127.0.0.1", () => {
    target.write(`${req.method} ${path} HTTP/1.1\r\n`);
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== "host") {
        target.write(`${key}: ${value}\r\n`);
      }
    }
    // 与普通请求一致：升级请求同样要带上网关身份头，否则上游会判定为未登录。
    target.write(`x-trim-username: ${process.env.FAKE_GATEWAY_USER ?? "admin"}\r\n`);
    target.write(`x-trim-isadmin: ${process.env.FAKE_GATEWAY_ADMIN ?? "true"}\r\n`);
    target.write(`x-trim-userid: ${process.env.FAKE_GATEWAY_UID ?? "1000"}\r\n`);
    target.write(`Host: 127.0.0.1:${targetPort}\r\n\r\n`);
    socket.pipe(target);
    target.pipe(socket);
  });
  target.on("error", () => socket.destroy());
  socket.on("error", () => target.destroy());
});

server.listen(listenPort, "127.0.0.1", () => {
  console.log(`假网关已启动：http://127.0.0.1:${listenPort}${prefix}`);
});
