import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";

interface Entity {
  id: string;
  name: string;
  area: string | null;
  domain: string;
  state: string;
  attributes: Record<string, unknown>;
}
interface Ticket { id: string; status: string; detail: string }

const actions: Record<string, string[]> = {
  light: ["turn_on", "turn_off"],
  fan: ["turn_on", "turn_off"],
  cover: ["open_cover", "close_cover"]
};

const POLL_INTERVAL = 15000;

export function EntitiesPage({ isAdmin }: { isAdmin: boolean }) {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [message, setMessage] = useState("");
  const { client, status } = useLive();

  const load = useCallback(async () => {
    try {
      setEntities(await api<Entity[]>("/entities"));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "entity") {
        const incoming = event.entity as Entity | undefined;
        if (incoming) {
          setEntities((current) => current.map((item) => (item.id === incoming.id ? { ...item, ...incoming } : item)));
        }
        return;
      }
      if (event.type === "resync") {
        void load();
      }
    });
  }, [client, load]);

  useEffect(() => {
    if (status === "open") {
      return;
    }
    const timer = window.setInterval(() => {
      void load();
    }, POLL_INTERVAL);
    return () => window.clearInterval(timer);
  }, [status, load]);

  async function sync() {
    try {
      const result = await api<{ count: number }>("/entities/sync", { method: "POST", body: "{}" });
      setMessage(`已同步 ${result.count} 个实体`);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "同步失败");
    }
  }

  async function control(entity: Entity, action: string) {
    const params: Record<string, unknown> = {};
    if (action === "set_temperature") {
      const value = window.prompt("目标温度", String(entity.attributes.temperature ?? 22));
      if (value === null) {
        return;
      }
      params.temperature = Number(value);
    }
    try {
      const ticket = await api<Ticket>("/commands", {
        method: "POST",
        body: JSON.stringify({ entityId: entity.id, action: `${entity.domain}.${action}`, params })
      });
      setMessage(`${entity.name}：${ticket.status} - ${ticket.detail}`);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "控制失败");
    }
  }

  return (
    <div>
      <div className="row">
        <h1>设备</h1>
        {isAdmin && <button onClick={() => void sync()}>同步 HA 状态</button>}
        <span className="muted">{status === "open" ? "状态实时更新" : `每 ${POLL_INTERVAL / 1000} 秒自动刷新`}</span>
      </div>
      {message && <p className={message.includes("confirmed") ? "ok" : "muted"}>{message}</p>}
      <div className="card">
        <table>
          <thead><tr><th>名称</th><th>区域</th><th>实体</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            {entities.map((entity) => (
              <tr key={entity.id}>
                <td>{entity.name}</td>
                <td>{entity.area ?? "-"}</td>
                <td>{entity.id}</td>
                <td>{entity.state}</td>
                <td>
                  <div className="row">
                    {(actions[entity.domain] ?? []).map((action) => (
                      <button key={action} disabled={!isAdmin} onClick={() => void control(entity, action)}>
                        {action.replace("_", " ")}
                      </button>
                    ))}
                    {entity.domain === "climate" && isAdmin && (
                      <button onClick={() => void control(entity, "set_temperature")}>设定温度</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
