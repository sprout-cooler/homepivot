import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer as createTcpServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startSocketBridge } from "../src/socket-bridge";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

/** Windows 用命名管道，类 Unix 用临时 Socket 文件。 */
function targetPath(): string {
  return process.platform === "win32"
    ? `\\\\.\\pipe\\homepivot-bridge-${randomUUID()}`
    : join(tmpdir(), `homepivot-bridge-${randomUUID()}.sock`);
}

describe("TCP → Unix Socket 端口桥接", () => {
  it("双向透传字节，供 compose 端口映射与健康检查使用", async () => {
    const socketPath = targetPath();
    const upstream = createTcpServer((socket) => {
      socket.on("data", (chunk) => socket.write(chunk));
    });
    await new Promise<void>((resolve) => upstream.listen(socketPath, resolve));
    cleanups.push(() => upstream.close());

    const bridge = await startSocketBridge(socketPath, 0, "127.0.0.1");
    cleanups.push(bridge.close);

    const echoed = await new Promise<string>((resolve, reject) => {
      const client = connect({ host: "127.0.0.1", port: bridge.port }, () => client.write("ping"));
      client.on("data", (data) => {
        resolve(data.toString());
        client.destroy();
      });
      client.on("error", reject);
    });

    expect(echoed).toBe("ping");
  });
});
