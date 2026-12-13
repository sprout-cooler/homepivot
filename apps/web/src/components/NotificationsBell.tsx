import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";
import { Icon, StatusChip, formatTime, type Tone } from "./ui";

interface NotificationEvent {
  id: number;
  kind: "device-offline" | "device-online" | "rule-error" | "lock-opened" | "command-rejected";
  title: string;
  detail: string;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
}

interface NotificationList {
  items: NotificationEvent[];
  unread: number;
}

const kindLabels: Record<NotificationEvent["kind"], string> = {
  "device-offline": "设备离线",
  "device-online": "设备恢复",
  "rule-error": "规则失败",
  "lock-opened": "门锁开启",
  "command-rejected": "命令拒绝"
};

const kindTones: Record<NotificationEvent["kind"], Tone> = {
  "device-offline": "warn",
  "device-online": "ok",
  "rule-error": "danger",
  "lock-opened": "accent",
  "command-rejected": "danger"
};

/**
 * 站内事件中心：铃铛 + 未读角标 + 最近通知列表。
 *
 * 只通过现有 `/ws/events` 接收新增事件，不做系统级推送；列表来自
 * `GET /api/v1/notifications`，服务端只保留最近 100 条。
 */
export function NotificationsBell({ isAdmin }: { isAdmin: boolean }) {
  const { client } = useLive();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationEvent[]>([]);
  const [unread, setUnread] = useState(0);
  const [message, setMessage] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  async function load() {
    try {
      const data = await api<NotificationList>("/notifications?limit=50");
      setItems(data.items);
      setUnread(data.unread);
    } catch {
      // 通知读取失败不影响主界面。
    }
  }

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (!client || client.status !== "open") {
        void load();
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [client]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "notification" && event.notification) {
        const notification = event.notification as NotificationEvent;
        setItems((current) => [notification, ...current].slice(0, 100));
        setUnread((current) => current + 1);
      }
      if (event.type === "notifications-cleared") {
        setItems([]);
        setUnread(0);
      }
      if (event.type === "notifications-read") {
        setUnread(0);
        setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
      }
      if (event.type === "resync") {
        void load();
      }
    });
  }, [client]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  async function markRead() {
    try {
      await api("/notifications/read", { method: "POST", body: "{}" });
      setUnread(0);
      setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "标记已读失败");
    }
  }

  async function clear() {
    if (!window.confirm("清空全部站内通知？")) {
      return;
    }
    try {
      await api("/notifications", { method: "DELETE" });
      setItems([]);
      setUnread(0);
      setMessage("");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "清空通知失败");
    }
  }

  return (
    <div className="notify-root" ref={rootRef}>
      <button
        className={open ? "notify-trigger active" : "notify-trigger"}
        type="button"
        aria-label={`通知${unread > 0 ? `（${unread} 条未读）` : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="bell" size={16} />
        <span>通知</span>
        {unread > 0 && <span className="notify-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <section className="notify-panel" aria-label="站内通知">
          <header className="notify-head">
            <div>
              <strong>站内通知</strong>
              <small>{unread > 0 ? `${unread} 条未读` : "全部已读"} · 仅保留最近 100 条</small>
            </div>
            <button className="icon-btn" type="button" aria-label="关闭通知" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          {message && <p className="notice-inline error">{message}</p>}
          <div className="notify-actions">
            <button className="btn ghost small" type="button" disabled={unread === 0} onClick={() => void markRead()}>
              全部已读
            </button>
            {isAdmin && (
              <button className="btn ghost small danger" type="button" disabled={items.length === 0} onClick={() => void clear()}>
                清空
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="notify-empty">暂无通知。设备离线、规则失败、门锁开启与命令被拒绝时会出现在这里。</p>
          ) : (
            <ul className="notify-list">
              {items.map((item) => (
                <li key={item.id} className={item.readAt ? "notify-item" : "notify-item unread"}>
                  <div className="notify-item-head">
                    <StatusChip tone={kindTones[item.kind]}>{kindLabels[item.kind]}</StatusChip>
                    <span>{formatTime(item.createdAt)}</span>
                  </div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
