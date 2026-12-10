import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { LiveContext } from "./live-context";
import { resolveBasePath } from "./runtime";
import { LiveClient, type LiveStatus } from "./ws";
import type { AuthUser } from "../../../packages/shared/src/index";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EntitiesPage } from "./pages/EntitiesPage";
import { LayoutPage } from "./pages/LayoutPage";
import { RulesPage } from "./pages/RulesPage";
import { AuditPage } from "./pages/AuditPage";
import { SettingsPage } from "./pages/SettingsPage";

type PageKey = "dashboard" | "entities" | "layout" | "rules" | "audit" | "settings";

const pages: Array<{ key: PageKey; label: string }> = [
  { key: "dashboard", label: "概览" },
  { key: "entities", label: "设备" },
  { key: "layout", label: "户型" },
  { key: "rules", label: "规则" },
  { key: "audit", label: "审计" },
  { key: "settings", label: "连接设置" }
];

const statusText: Record<LiveStatus, string> = {
  connecting: "实时连接中",
  open: "实时已连接",
  reconnecting: "实时重连中",
  offline: "实时已断开",
  unauthorized: "实时未授权"
};

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<PageKey>("dashboard");
  const [client, setClient] = useState<LiveClient | null>(null);
  const [status, setStatus] = useState<LiveStatus>("offline");

  const loadUser = useCallback(async () => {
    try {
      setUser(await api<AuthUser>("/auth/me"));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  useEffect(() => {
    if (!user) {
      return;
    }
    let live: LiveClient | null = null;
    let disposed = false;
    void resolveBasePath().then(() => {
      if (disposed) {
        return;
      }
      live = new LiveClient();
      setClient(live);
      live.onStatus(setStatus);
      live.connect();
    });
    return () => {
      disposed = true;
      live?.close();
      setClient(null);
      setStatus("offline");
    };
  }, [user]);

  const liveValue = useMemo(() => ({ client, status }), [client, status]);

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST", body: "{}" });
    } catch {
      // 注销失败也要回到登录页，避免界面停在已失效的会话上。
    }
    setUser(null);
  }

  if (loading) {
    return <div className="center">正在加载…</div>;
  }

  if (!user) {
    return <AuthPage onAuthenticated={loadUser} />;
  }

  return (
    <LiveContext.Provider value={liveValue}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <strong>家枢</strong>
            <span>HomePivot</span>
          </div>
          <nav>
            {pages.map((item) => (
              <button
                key={item.key}
                className={page === item.key ? "nav active" : "nav"}
                onClick={() => setPage(item.key)}
              >
                {item.label}
              </button>
            ))}
          </nav>
          <div className="user-box">
            <span>{user.username}</span>
            <small>{user.role === "admin" ? "管理员" : "成员"}</small>
            <small className={`live-state live-${status}`}>{statusText[status]}</small>
            <button className="secondary logout" onClick={() => void logout()}>退出登录</button>
          </div>
        </aside>
        <main className="main">
          {page === "dashboard" && <DashboardPage />}
          {page === "entities" && <EntitiesPage isAdmin={user.role === "admin"} />}
          {page === "layout" && <LayoutPage isAdmin={user.role === "admin"} />}
          {page === "rules" && <RulesPage isAdmin={user.role === "admin"} />}
          {page === "audit" && <AuditPage />}
          {page === "settings" && <SettingsPage />}
        </main>
      </div>
    </LiveContext.Provider>
  );
}
