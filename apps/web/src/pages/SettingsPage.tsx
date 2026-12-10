import { useEffect, useState } from "react";
import { api } from "../api";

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

  return (
    <div>
      <h1>连接设置</h1>
      <div className="card grid">
        <label>Home Assistant 地址<input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="http://homeassistant.local:8123" /></label>
        <label>长期访问令牌<input type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={settings?.configured ? "留空表示保持原令牌" : "粘贴令牌"} /></label>
        <label>模式
          <select value={mode} onChange={(event) => setMode(event.target.value as "live" | "mock")}>
            <option value="mock">模拟 HA（本地验证）</option>
            <option value="live">真实 HA</option>
          </select>
        </label>
        <label>允许目标白名单（每行一个实体 ID）<textarea value={targets} onChange={(event) => setTargets(event.target.value)} /></label>
        <button onClick={() => void save()}>保存并测试连接</button>
        {message && <p className={message.includes("已保存") ? "ok" : "error"}>{message}</p>}
      </div>
    </div>
  );
}
