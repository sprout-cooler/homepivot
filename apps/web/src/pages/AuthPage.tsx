import { useState } from "react";
import { api } from "../api";
import { Icon, ThemeSwitch } from "../components/ui";
import type { ThemeMode } from "../theme";

export function AuthPage({
  onAuthenticated,
  themeMode,
  onThemeChange
}: {
  onAuthenticated: () => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "init">("login");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await api(mode === "login" ? "/auth/login" : "/auth/init", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "认证失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth">
      <aside className="auth-visual">
        <div className="auth-brand">
          <span className="brand-mark">
            <Icon name="pivot" size={22} />
          </span>
          <span>
            <strong>家枢</strong>
            <small>HomePivot</small>
          </span>
        </div>
        <div className="auth-message">
          <p className="eyebrow">Home Assistant 编排中枢</p>
          <h1>
            让家的每一次
            <br />
            状态变化
            <br />
            <em>都有回应。</em>
          </h1>
          <p>实时同步、规则联动、户型编排与完整审计，一个界面掌握全屋。</p>
        </div>
        <ul className="auth-features">
          <li>
            <Icon name="bolt" size={16} />
            规则联动与授权执行
          </li>
          <li>
            <Icon name="layout" size={16} />
            2D 户型与设备定位
          </li>
          <li>
            <Icon name="shield" size={16} />
            全链路审计留痕
          </li>
        </ul>
        <div className="auth-orbit" aria-hidden="true">
          <span className="orbit orbit-1" />
          <span className="orbit orbit-2" />
          <span className="orbit orbit-core" />
        </div>
      </aside>
      <section className="auth-panel">
        <div className="auth-theme">
          <ThemeSwitch mode={themeMode} onChange={onThemeChange} />
        </div>
        <form className="auth-card" onSubmit={submit}>
          <div className="auth-card-head">
            <p className="eyebrow">{mode === "login" ? "Welcome back" : "First run"}</p>
            <h2>{mode === "login" ? "登录家枢" : "创建首位管理员"}</h2>
            <p>{mode === "login" ? "登录家庭设备编排台，继续管理全屋状态。" : "首次使用需要创建一个管理员账户。"}</p>
          </div>
          <label className="field">
            <span>用户名</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="输入用户名"
              autoComplete="username"
              required
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="输入密码"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
            />
          </label>
          {error && <p className="notice error">{error}</p>}
          <button className="btn block" type="submit" disabled={submitting}>
            {submitting ? "正在验证…" : mode === "login" ? "登录" : "创建管理员"}
          </button>
          <button
            className="btn ghost block"
            type="button"
            onClick={() => setMode(mode === "login" ? "init" : "login")}
          >
            {mode === "login" ? "首次使用：创建管理员" : "返回登录"}
          </button>
        </form>
      </section>
    </div>
  );
}
