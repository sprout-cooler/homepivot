import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon, PageHeader, StatusChip } from "../components/ui";

interface Settings {
  url: string;
  mode: "live" | "mock";
  allowedTargets: string[];
  configured: boolean;
}

export function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [mode, setMode] = useState<"live" | "mock">("mock");
  const [targets, setTargets] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    api<Settings>("/settings/ha").then((value) => {
      setSettings(value);
      setUrl(value.url);
      setMode(value.mode);
      setTargets(value.allowedTargets.join("\n"));
    }).catch((err) => setMessage(err instanceof Error ? err.message : "读取失败"));
  }, []);

  async function save() {
    try {
      await api("/settings/ha", {
        method: "PUT",
        body: JSON.stringify({ url, token, mode })
      });
      await api("/settings/security", {
        method: "PUT",
        body: JSON.stringify({ allowedTargets: targets.split("\n").map((item) => item.trim()).filter(Boolean) })
      });
      setMessage("连接设置已保存");
      setToken("");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  const targetCount = targets.split("\n").filter((item) => item.trim()).length;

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
              <p>只有列表内的实体才允许被控制</p>
            </div>
            <span className="panel-icon">
              <Icon name="shield" size={18} />
            </span>
          </div>
          <label className="field">
            <span>允许目标（每行一个实体 ID）</span>
            <textarea
              value={targets}
              onChange={(event) => setTargets(event.target.value)}
              placeholder={"light.living_room\nswitch.air_purifier"}
            />
            <small>当前已配置 {targetCount} 个目标。</small>
          </label>
        </section>
      </div>

      <div className="form-actions">
        <button className="btn" onClick={() => void save()}>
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
