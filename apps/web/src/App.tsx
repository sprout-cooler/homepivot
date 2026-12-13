import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { LiveContext } from "./live-context";
import { ensureBasePath } from "./runtime";
import { LiveClient, type LiveStatus } from "./ws";
import type { AuthUser } from "../../../packages/shared/src/index";
import { Icon, LiveBadge, ThemeSwitch, type IconName } from "./components/ui";
import { applyTheme, readThemeMode, saveThemeMode, type ThemeMode } from "./theme";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EntitiesPage } from "./pages/EntitiesPage";
import { LayoutPage } from "./pages/LayoutPage";
import { RulesPage } from "./pages/RulesPage";
import { AuditPage } from "./pages/AuditPage";
import { AccountsPage } from "./pages/AccountsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ScenesPage } from "./pages/ScenesPage";
import { NotificationsBell } from "./components/NotificationsBell";

type PageKey = "dashboard" | "entities" | "layout" | "rules" | "scenes" | "audit" | "accounts" | "settings";

const pages: Array<{ key: PageKey; label: string; icon: IconName }> = [
  { key: "dashboard", label: "概览", icon: "dashboard" },
  { key: "entities", label: "设备", icon: "entities" },
  { key: "layout", label: "户型", icon: "layout" },
  { key: "rules", label: "规则", icon: "rules" },
  { key: "scenes", label: "场景", icon: "scene" },
  { key: "audit", label: "审计", icon: "audit" },
  { key: "accounts", label: "账号", icon: "user" },
  { key: "settings", label: "连接设置", icon: "settings" }
];

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<PageKey>("dashboard");
  const [client, setClient] = useState<LiveClient | null>(null);
  const [status, setStatus] = useState<LiveStatus>("offline");
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readThemeMode());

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
    applyTheme(themeMode);
    saveThemeMode(themeMode);
    if (themeMode !== "system" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      applyTheme("system");
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [themeMode]);

  useEffect(() => {
    if (!user) {
      return;
    }
    let live: LiveClient | null = null;
    let disposed = false;
    void ensureBasePath().then(() => {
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
    return (
      <div className="boot">
        <span className="brand-mark">
          <Icon name="pivot" size={28} />
        </span>
        <span>正在接入家枢…</span>
        <span className="boot-bar" aria-hidden="true" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage onAuthenticated={loadUser} themeMode={themeMode} onThemeChange={setThemeMode} />;
  }

  return (
    <LiveContext.Provider value={liveValue}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">
              <Icon name="pivot" size={22} />
            </span>
            <span className="brand-copy">
              <strong>
                家枢
                <span className="fn-ver-badge" data-fn-version="" />
              </strong>
              <small>HomePivot</small>
            </span>
          </div>
          <nav className="nav-list" aria-label="主导航">
            {pages.map((item) => (
              <button
                key={item.key}
                className={page === item.key ? "nav active" : "nav"}
                aria-current={page === item.key ? "page" : undefined}
                onClick={() => setPage(item.key)}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-footer">
            <NotificationsBell isAdmin={user.role === "admin"} />
            <div className="theme-row">
              <span>外观</span>
              <ThemeSwitch mode={themeMode} onChange={setThemeMode} />
            </div>
            <div className="sidebar-status">
              <span>实时通道</span>
              <LiveBadge />
            </div>
            <div className="user-card">
              <span className="avatar">{user.username.slice(0, 1).toUpperCase()}</span>
              <span className="user-meta">
                <strong>{user.username}</strong>
                <small>{user.role === "admin" ? "管理员" : "成员"}</small>
              </span>
              <button
                className="icon-btn"
                onClick={() => void logout()}
                title="退出登录"
                aria-label="退出登录"
              >
                <Icon name="logout" size={18} />
              </button>
            </div>
          </div>
        </aside>
        <main className="main">
          <div className="main-inner" key={page}>
            {page === "dashboard" && <DashboardPage />}
            {page === "entities" && <EntitiesPage isAdmin={user.role === "admin"} />}
            {page === "layout" && <LayoutPage isAdmin={user.role === "admin"} />}
            {page === "rules" && <RulesPage isAdmin={user.role === "admin"} />}
            {page === "scenes" && <ScenesPage isAdmin={user.role === "admin"} />}
            {page === "audit" && <AuditPage />}
            {page === "accounts" && <AccountsPage user={user} />}
            {page === "settings" && <SettingsPage isAdmin={user.role === "admin"} />}
          </div>
        </main>
      </div>
    </LiveContext.Provider>
  );
}
