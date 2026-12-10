import http from "node:http";

const listenPort = Number(process.env.FAKE_GATEWAY_PORT ?? 8788);
const targetPort = Number(process.env.HOMEPIVOT_PORT ?? 8787);
const prefix = process.env.HOMEPIVOT_GATEWAY_PREFIX ?? "/app/homepivot";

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

server.on("upgrade", (req, socket) => {
  const path = (req.url ?? "/").startsWith(prefix) ? (req.url ?? "/").slice(prefix.length) || "/" : req.url;
  const target = http.connect({ host: "127.0.0.1", port: targetPort }, () => {
    target.write(`${req.method} ${path} HTTP/1.1\r\n`);
    for (const [key, value] of Object.entries(req.headers)) {
      if (key !== "host") {
        target.write(`${key}: ${value}\r\n`);
      }
    }
    target.write(`Host: 127.0.0.1:${targetPort}\r\n\r\n`);
    socket.pipe(target);
    target.pipe(socket);
  });
  target.on("error", () => socket.destroy());
});

server.listen(listenPort, "127.0.0.1", () => {
  console.log(`假网关已启动：http://127.0.0.1:${listenPort}${prefix}`);
});
