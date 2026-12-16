import { createServer, connect } from "node:net";

/**
 * 把容器内的 TCP 端口转发到 Unix Socket。
 *
 * fnOS 网关只支持经 `gatewaySocket`（Unix Socket）转发，而 Docker 的 `ports`
 * 发布需要容器内有 TCP 监听。主服务继续只监听 Socket，保持网关链路不变；
 * 这个桥接进程在 8787 上接住端口映射，原样转发到同一个 Socket，
 * 让健康检查、本机排障与 HTTP/WebSocket 都能经端口访问。
 */
export interface SocketBridge {
  /** 实际监听的 TCP 端口（传入 0 时由系统分配）。 */
  port: number;
  close: () => void;
}

export function startSocketBridge(socketPath: string, port: number, host = "0.0.0.0"): Promise<SocketBridge> {
  const server = createServer((client) => {
    const upstream = connect(socketPath);
    const teardown = (): void => {
      client.destroy();
      upstream.destroy();
    };
    client.on("error", teardown);
    upstream.on("error", teardown);
    client.pipe(upstream);
    upstream.pipe(client);
  });

  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.removeListener("error", onError);
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : port,
        close: () => server.close()
      });
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}
