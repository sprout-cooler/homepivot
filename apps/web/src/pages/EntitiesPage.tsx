import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";
import {
  EmptyState,
  Icon,
  PageHeader,
  StatusChip,
  domainIcon,
  type Tone
} from "../components/ui";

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

const actionLabels: Record<string, string> = {
  turn_on: "开启",
  turn_off: "关闭",
  open_cover: "打开",
  close_cover: "关闭"
};

const domainLabels: Record<string, string> = {
  light: "灯光",
  fan: "风扇",
  cover: "窗帘",
  climate: "温控",
  sensor: "传感器",
  switch: "开关",
  lock: "门锁"
};

const stateLabels: Record<string, string> = {
  on: "开启",
  off: "关闭",
  open: "打开",
  closed: "关闭",
  unavailable: "离线",
  unknown: "未知",
  playing: "播放中",
  idle: "待机",
  heating: "制热",
  cooling: "制冷"
};

const POLL_INTERVAL = 15000;

function stateTone(state: string): Tone {
  const value = state.toLowerCase();
  if (value === "on" || value === "open" || value === "playing" || value === "heating" || value === "cooling") {
    return "ok";
  }
  if (value === "unavailable" || value === "unknown") {
    return "warn";
  }
  return "muted";
}

export function EntitiesPage({ isAdmin }: { isAdmin: boolean }) {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [message, setMessage] = useState("");
  const [activeDomain, setActiveDomain] = useState("all");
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

  const domains = useMemo(() => Array.from(new Set(entities.map((entity) => entity.domain))).sort(), [entities]);

  const domainCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entity of entities) {
      counts[entity.domain] = (counts[entity.domain] ?? 0) + 1;
    }
    return counts;
  }, [entities]);

  const visible = useMemo(
    () => (activeDomain === "all" ? entities : entities.filter((entity) => entity.domain === activeDomain)),
    [entities, activeDomain]
  );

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
    <div className="stack">
      <PageHeader
        eyebrow="设备中心"
        title="设备"
        subtitle={`共 ${entities.length} 个实体 · ${
          status === "open" ? "状态实时同步" : `每 ${POLL_INTERVAL / 1000} 秒自动刷新`
        }`}
        actions={
          isAdmin ? (
            <button className="btn" onClick={() => void sync()}>
              <Icon name="refresh" size={15} />
              同步 HA 状态
            </button>
          ) : (
            <span className="chip chip-muted">只读权限</span>
          )
        }
      />
      {message && <p className={message.includes("confirmed") ? "notice ok" : "notice"}>{message}</p>}

      {entities.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="entities"
            title="还没有设备实体"
            hint={isAdmin ? "点击「同步 HA 状态」从 Home Assistant 拉取实体，随后即可在这里控制设备。" : "管理员同步 Home Assistant 实体后，设备会出现在这里。"}
          />
        </div>
      ) : (
        <>
          <div className="filter-bar" role="group" aria-label="按设备类型筛选">
            <button
              className={activeDomain === "all" ? "filter active" : "filter"}
              aria-pressed={activeDomain === "all"}
              onClick={() => setActiveDomain("all")}
            >
              全部
              <span>{entities.length}</span>
            </button>
            {domains.map((domain) => (
              <button
                key={domain}
                className={activeDomain === domain ? "filter active" : "filter"}
                aria-pressed={activeDomain === domain}
                onClick={() => setActiveDomain(domain)}
              >
                <Icon name={domainIcon(domain)} size={15} />
                {domainLabels[domain] ?? domain}
                <span>{domainCounts[domain] ?? 0}</span>
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="panel">
              <EmptyState icon="device" title="该类型下暂无设备" hint="切换其他类型，或等待下一次状态同步。" />
            </div>
          ) : (
            <div className="device-grid">
              {visible.map((entity) => (
                <article className={`device-card domain-${entity.domain}`} key={entity.id}>
                  <div className="device-top">
                    <span className="device-avatar">
                      <Icon name={domainIcon(entity.domain)} size={20} />
                    </span>
                    <StatusChip tone={stateTone(entity.state)}>
                      {stateLabels[entity.state.toLowerCase()] ?? entity.state}
                    </StatusChip>
                  </div>
                  <div className="device-name">
                    <h3>{entity.name}</h3>
                    <p>{entity.area ?? "未分配区域"} · {domainLabels[entity.domain] ?? entity.domain}</p>
                  </div>
                  <code className="entity-id" title={entity.id}>{entity.id}</code>
                  <div className="device-actions">
                    {(actions[entity.domain] ?? []).map((action) => (
                      <button
                        key={action}
                        className="btn ghost small"
                        disabled={!isAdmin}
                        onClick={() => void control(entity, action)}
                      >
                        {actionLabels[action] ?? action.replace(/_/g, " ")}
                      </button>
                    ))}
                    {entity.domain === "climate" && isAdmin && (
                      <button className="btn ghost small" onClick={() => void control(entity, "set_temperature")}>
                        设定温度
                      </button>
                    )}
                    {(actions[entity.domain] ?? []).length === 0 && entity.domain !== "climate" && (
                      <span className="muted small">只读实体</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
