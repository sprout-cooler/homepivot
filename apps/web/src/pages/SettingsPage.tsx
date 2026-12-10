import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { EmptyState, Icon, PageHeader, StatusChip, domainIcon } from "../components/ui";

interface Settings {
  url: string;
  mode: "live" | "mock";
  allowedTargets: string[];
  configured: boolean;
}

interface Entity {
  id: string;
  name: string;
  domain: string;
  area: string | null;
  state: string;
}

const domainLabels: Record<string, string> = {
  light: "灯光",
  fan: "风扇",
  cover: "窗帘",
  climate: "温控",
  sensor: "传感器",
  switch: "开关",
  lock: "门锁"
};

const domainOrder = ["light", "fan", "cover", "climate", "switch", "lock", "sensor"];

function domainRank(domain: string): number {
  const index = domainOrder.indexOf(domain);
  return index === -1 ? domainOrder.length : index;
}

export function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [mode, setMode] = useState<"live" | "mock">("mock");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [activeDomain, setActiveDomain] = useState("all");
  const [message, setMessage] = useState("");

  useEffect(() => {
    api<Settings>("/settings/ha").then((value) => {
      setSettings(value);
      setUrl(value.url);
      setMode(value.mode);
      setSelected(value.allowedTargets);
    }).catch((err) => setMessage(err instanceof Error ? err.message : "读取失败"));
    api<Entity[]>("/entities").then(setEntities).catch(() => {
      // 实体列表拉取失败不影响已保存白名单的展示与保存。
    });
  }, []);

  const knownIds = useMemo(() => new Set(entities.map((entity) => entity.id)), [entities]);
  const unknownTargets = useMemo(
    () => selected.filter((id) => !knownIds.has(id)),
    [selected, knownIds]
  );

  const domains = useMemo(() => {
    const unique = Array.from(new Set(entities.map((entity) => entity.domain)));
    return unique.sort((a, b) => domainRank(a) - domainRank(b) || a.localeCompare(b));
  }, [entities]);

  const domainCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entity of entities) {
      counts[entity.domain] = (counts[entity.domain] ?? 0) + 1;
    }
    return counts;
  }, [entities]);

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return entities.filter((entity) => {
      if (activeDomain !== "all" && entity.domain !== activeDomain) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return (
        entity.name.toLowerCase().includes(keyword) ||
        entity.id.toLowerCase().includes(keyword) ||
        (entity.area ?? "").toLowerCase().includes(keyword)
      );
    });
  }, [entities, activeDomain, query]);

  function toggleTarget(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  async function save() {
    if (!settings) {
      return;
    }
    try {
      await api("/settings/ha", {
        method: "PUT",
        body: JSON.stringify({ url, token, mode })
      });
      await api("/settings/security", {
        method: "PUT",
        body: JSON.stringify({ allowedTargets: selected })
      });
      setMessage("连接设置已保存");
      setToken("");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  return (
    <div className="stack">
      <PageHeader
        eyebrow="接入与安全"
        title="连接设置"
        subtitle="配置 Home Assistant 接入、运行模式与允许控制的目标白名单。"
        actions={
          settings ? (
            <StatusChip tone={settings.configured ? "ok" : "warn"}>
              {settings.configured ? "已配置" : "待配置"}
            </StatusChip>
          ) : null
        }
      />

      <div className="settings-grid">
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>Home Assistant 连接</h2>
              <p>修改后将用于健康检查与设备同步</p>
            </div>
            <span className="panel-icon">
              <Icon name="plug" size={18} />
            </span>
          </div>
          <div className="form-grid">
            <label className="field">
              <span>服务地址</span>
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="http://homeassistant.local:8123"
              />
              <small>支持局域网地址或可访问的公网地址。</small>
            </label>
            <label className="field">
              <span>长期访问令牌</span>
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={settings?.configured ? "留空表示保持原令牌" : "粘贴令牌"}
              />
              <small>留空表示保持现有令牌不变。</small>
            </label>
            <label className="field">
              <span>运行模式</span>
              <select value={mode} onChange={(event) => setMode(event.target.value as "live" | "mock")}>
                <option value="mock">模拟 HA（本地验证）</option>
                <option value="live">真实 HA</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>目标白名单</h2>
              <p>勾选允许被控制的实体，未勾选的实体将被拒绝执行</p>
            </div>
            <span className="panel-icon">
              <Icon name="shield" size={18} />
            </span>
          </div>

          {entities.length > 0 ? (
            <div className="target-toolbar">
              <label className="field">
                <span>搜索实体</span>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="按实体名称或实体 ID 搜索"
                />
              </label>
              <div className="filter-bar" role="group" aria-label="按实体类型筛选">
                <button
                  type="button"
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
                    type="button"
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
            </div>
          ) : (
            <EmptyState
              icon="entities"
              title="还没有可勾选的实体"
              hint="请先在「设备」页面同步 Home Assistant 状态；已保存的白名单会保留。"
            />
          )}

          {entities.length > 0 && visible.length === 0 && (
            <p className="muted small">没有匹配的实体。</p>
          )}

          {visible.length > 0 && (
            <div className="target-list" role="group" aria-label="可控制的实体">
              {visible.map((entity) => {
                const checked = selected.includes(entity.id);
                return (
                  <label
                    key={entity.id}
                    className={checked ? "target-item selected" : "target-item"}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTarget(entity.id)}
                    />
                    <span className="target-icon">
                      <Icon name={domainIcon(entity.domain)} size={16} />
                    </span>
                    <span className="target-meta">
                      <strong>{entity.name}</strong>
                      <code title={entity.id}>{entity.id}</code>
                    </span>
                    <span className="target-domain">
                      {domainLabels[entity.domain] ?? entity.domain}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {unknownTargets.length > 0 && (
            <div className="target-missing">
              <p>以下已保存的实体当前不在同步列表中，仍保留在白名单：</p>
              {unknownTargets.map((id) => (
                <label key={id} className="target-item selected">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => toggleTarget(id)}
                  />
                  <span className="target-icon">
                    <Icon name={domainIcon(id.split(".")[0] ?? "")} size={16} />
                  </span>
                  <span className="target-meta">
                    <strong>未同步实体</strong>
                    <code title={id}>{id}</code>
                  </span>
                </label>
              ))}
            </div>
          )}

          <small className="target-summary">
            已选择 {selected.length} 个目标，仅勾选的实体允许被控制。
          </small>
        </section>
      </div>

      <div className="form-actions">
        <button className="btn" onClick={() => void save()} disabled={!settings}>
          <Icon name="save" size={15} />
          保存并测试连接
        </button>
        {message && (
          <span className={message.includes("已保存") ? "notice-inline ok" : "notice-inline error"}>{message}</span>
        )}
      </div>
    </div>
  );
}
