import { useState } from "react";
import { api } from "../api";

export function AuthPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "init">("login");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api(mode === "login" ? "/auth/login" : "/auth/init", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "认证失败");
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <h1>家枢 HomePivot</h1>
        <p className="muted">{mode === "login" ? "登录家庭设备编排台" : "创建首位管理员"}</p>
        <input placeholder="用户名" value={username} onChange={(event) => setUsername(event.target.value)} />
        <input type="password" placeholder="密码" value={password} onChange={(event) => setPassword(event.target.value)} />
        <button type="submit">{mode === "login" ? "登录" : "创建管理员"}</button>
        <button type="button" className="secondary" onClick={() => setMode(mode === "login" ? "init" : "login")}>
          {mode === "login" ? "首次使用：创建管理员" : "返回登录"}
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}
