import { wsUrl } from "./runtime";

export type LiveStatus = "connecting" | "open" | "reconnecting" | "offline" | "unauthorized";

export interface LiveEvent {
  type: string;
  [key: string]: unknown;
}

type EventHandler = (event: LiveEvent) => void;
type StatusHandler = (status: LiveStatus) => void;

const MAX_RETRY_DELAY = 30000;
const BASE_RETRY_DELAY = 1000;

/**
 * 实时通道客户端。
 *
 * 负责连接服务端 `/ws/events`，并处理断线重连：
 * - 重连采用指数退避（1s → 2s → 4s …… 上限 30s）；
 * - 浏览器网络恢复（online 事件）时立即重试；
 * - 重连成功后派发 `resync` 事件，由页面重新拉一次 REST 全量数据，
 *   补齐断线期间丢失的增量。
 */
export class LiveClient {
  private socket: WebSocket | null = null;
  private timer: number | null = null;
  private retries = 0;
  private closed = false;
  private statusValue: LiveStatus = "offline";
  private readonly eventHandlers = new Set<EventHandler>();
  private readonly statusHandlers = new Set<StatusHandler>();

  get status(): LiveStatus {
    return this.statusValue;
  }

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => {
      this.eventHandlers.delete(handler);
    };
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.statusValue);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  connect(): void {
    if (this.closed) {
      return;
    }
    window.addEventListener("online", this.handleOnline);
    this.open();
  }

  close(): void {
    this.closed = true;
    window.removeEventListener("online", this.handleOnline);
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.socket?.close();
    this.socket = null;
  }

  private readonly handleOnline = (): void => {
    if (this.closed) {
      return;
    }
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.retries = 0;
    this.open();
  };

  private setStatus(status: LiveStatus): void {
    if (this.statusValue === status) {
      return;
    }
    this.statusValue = status;
    for (const handler of this.statusHandlers) {
      handler(status);
    }
  }

  private open(): void {
    if (this.closed) {
      return;
    }
    this.setStatus(this.retries === 0 ? "connecting" : "reconnecting");
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.retries = 0;
      this.setStatus("open");
      this.emit({ type: "resync" });
    };

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as LiveEvent;
        if (!payload || typeof payload.type !== "string") {
          return;
        }
        if (payload.type === "error" && payload.code === "UNAUTHORIZED") {
          this.setStatus("unauthorized");
        }
        this.emit(payload);
      } catch {
        // 非法帧直接忽略，保持连接。
      }
    };

    socket.onerror = () => {
      // 交由 onclose 统一处理重连，避免重复调度。
    };

    socket.onclose = () => {
      if (this.closed) {
        return;
      }
      this.setStatus("offline");
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.closed) {
      return;
    }
    const delay = Math.min(MAX_RETRY_DELAY, BASE_RETRY_DELAY * 2 ** Math.min(this.retries, 5));
    this.retries += 1;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.open();
    }, delay);
  }

  private emit(event: LiveEvent): void {
    for (const handler of this.eventHandlers) {
      handler(event);
    }
  }
}
