// `ws` 没有随包提供 TypeScript 声明；测试只用到「起服务、收消息、回消息、关闭」这几项，
// 这里按最小表面声明，避免为了两处测试引入额外类型依赖。
declare module "ws" {
  import type { Server } from "node:http";

  export interface WsSocket {
    send(data: string): void;
    close(): void;
    terminate(): void;
    on(event: "message", listener: (data: unknown) => void): void;
    on(event: "close", listener: () => void): void;
    on(event: "error", listener: (error: unknown) => void): void;
  }

  export class WebSocketServer {
    constructor(options: { server?: Server; path?: string });
    on(event: "connection", listener: (socket: WsSocket) => void): void;
    close(callback?: () => void): void;
    readonly clients: Set<WsSocket>;
  }
}
