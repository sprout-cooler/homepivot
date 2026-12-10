import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { EmptyState, Icon, PageHeader, StatusChip, formatTime } from "../components/ui";
import type { AuthUser, Role, UserAccount } from "../../../../packages/shared/src/index";

const roleLabels: Record<Role, string> = {
  admin: "管理员",
  member: "成员"
};

export function AccountsPage({ user }: { user: AuthUser }) {
  const isAdmin = user.role === "admin";
  const isGatewayUser = user.source === "gateway";
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [listError, setListError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changing, setChanging] = useState(false);

  const [createUsername, setCreateUsername] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRole, setCreateRole] = useState<Role>("member");
  const [creating, setCreating] = useState(false);

  const loadAccounts = useCallback(async () => {
    if (!isAdmin) {
      return;
    }
    try {
      setAccounts(await api<UserAccount[]>("/users"));
      setListError("");
    } catch (err) {
      setListError(err instanceof Error ? err.message : "读取账号失败");
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  function resetNotices() {
    setMessage("");
    setError("");
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (changing) {
      return;
    }
    resetNotices();
    if (newPassword.length < 8) {
      setError("新密码至少 8 字符");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    setChanging(true);
    try {
      await api("/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage("密码已更新，其他设备上的登录会话已失效");
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改密码失败");
    } finally {
      setChanging(false);
    }
  }

  async function createAccount(event: React.FormEvent) {
    event.preventDefault();
    if (creating) {
      return;
    }
    resetNotices();
    if (createUsername.trim().length < 3) {
      setError("用户名至少 3 字符");
      return;
    }
    if (createPassword.length < 8) {
      setError("密码至少 8 字符");
      return;
    }
    setCreating(true);
    try {
      const created = await api<UserAccount>("/users", {
        method: "POST",
        body: JSON.stringify({ username: createUsername.trim(), password: createPassword, role: createRole })
      });
      setCreateUsername("");
      setCreatePassword("");
      setCreateRole("member");
      setMessage(`已创建账号 ${created.username}（${roleLabels[created.role]}）`);
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建账号失败");
    } finally {
      setCreating(false);
    }
  }

  async function updateAccount(account: UserAccount, patch: { role?: Role; disabled?: boolean }) {
    resetNotices();
    try {
      await api<UserAccount>(`/users/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch)
      });
      setMessage(`账号 ${account.username} 已更新`);
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新账号失败");
    }
  }

  async function resetPassword(account: UserAccount) {
    resetNotices();
    const password = window.prompt(`为 ${account.username} 设置新密码（至少 8 字符）`, "");
    if (password === null) {
      return;
    }
    if (password.length < 8) {
      setError("密码至少 8 字符");
      return;
    }
    try {
      await api(`/users/${account.id}/password`, {
        method: "POST",
        body: JSON.stringify({ password })
      });
      setMessage(`已重置 ${account.username} 的密码，其旧会话已失效`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置密码失败");
    }
  }

  return (
    <div className="stack">
      <PageHeader
        eyebrow="账号与权限"
        title="账号"
        subtitle={isAdmin ? "管理成员账号、角色与状态，并维护自己的登录密码。" : "维护自己的登录密码。"}
      />

      {(message || error) && (
        <p className={error ? "notice error" : "notice ok"}>{error || message}</p>
      )}

      <div className={isAdmin ? "settings-grid" : undefined}>
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>修改我的密码</h2>
              <p>{isGatewayUser ? "当前账号由 fnOS 网关统一认证" : `当前账号：${user.username}`}</p>
            </div>
            <span className="panel-icon">
              <Icon name="lock" size={18} />
            </span>
          </div>
          {isGatewayUser ? (
            <p className="muted small">网关账号使用 fnOS 登录态，无需在 HomePivot 内设置密码。</p>
          ) : (
            <form className="form-grid" onSubmit={changePassword}>
              <label className="field">
                <span>当前密码</span>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="field">
                <span>新密码</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="至少 8 字符"
                  required
                />
              </label>
              <label className="field">
                <span>确认新密码</span>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </label>
              <div className="form-actions">
                <button className="btn" type="submit" disabled={changing}>
                  {changing ? "正在更新…" : "更新密码"}
                </button>
              </div>
            </form>
          )}
        </section>

        {isAdmin && (
          <section className="panel form-panel">
            <div className="panel-head">
              <div>
                <h2>创建成员账号</h2>
                <p>新账号可直接用用户名和密码登录</p>
              </div>
              <span className="panel-icon">
                <Icon name="user" size={18} />
              </span>
            </div>
            <form className="form-grid" onSubmit={createAccount}>
              <label className="field">
                <span>用户名</span>
                <input
                  value={createUsername}
                  onChange={(event) => setCreateUsername(event.target.value)}
                  placeholder="至少 3 字符"
                  autoComplete="off"
                  required
                />
              </label>
              <label className="field">
                <span>初始密码</span>
                <input
                  type="password"
                  value={createPassword}
                  onChange={(event) => setCreatePassword(event.target.value)}
                  placeholder="至少 8 字符"
                  autoComplete="new-password"
                  required
                />
              </label>
              <label className="field">
                <span>角色</span>
                <select value={createRole} onChange={(event) => setCreateRole(event.target.value as Role)}>
                  <option value="member">成员</option>
                  <option value="admin">管理员</option>
                </select>
              </label>
              <div className="form-actions">
                <button className="btn" type="submit" disabled={creating}>
                  {creating ? "正在创建…" : "创建账号"}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>

      {isAdmin && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>账号列表</h2>
              <p>角色与停用状态修改后会立即生效；停用会同时注销该账号的所有会话。</p>
            </div>
            <span className="count-pill">{accounts.length} 个账号</span>
          </div>
          {listError && <p className="notice error">{listError}</p>}
          {accounts.length === 0 ? (
            <EmptyState icon="user" title="还没有账号" hint="创建成员账号后，可在这里调整角色与状态。" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>账号</th>
                    <th>来源</th>
                    <th>角色</th>
                    <th>状态</th>
                    <th>创建时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((account) => {
                    const isSelf = account.id === user.id;
                    const gateway = account.source === "gateway";
                    return (
                      <tr key={account.id}>
                        <td>
                          <strong>{account.username}</strong>
                          {isSelf && <span className="muted small"> · 当前登录</span>}
                          <div className="muted small mono">{account.id}</div>
                        </td>
                        <td>{gateway ? "fnOS 网关" : "本地账号"}</td>
                        <td>
                          <select
                            className="account-select"
                            value={account.role}
                            disabled={gateway || isSelf}
                            title={gateway ? "网关账号的角色由 fnOS 账号权限同步" : isSelf ? "不能修改当前登录账号的角色" : undefined}
                            onChange={(event) => void updateAccount(account, { role: event.target.value as Role })}
                          >
                            <option value="member">成员</option>
                            <option value="admin">管理员</option>
                          </select>
                        </td>
                        <td>
                          <StatusChip tone={account.disabled ? "danger" : "ok"}>
                            {account.disabled ? "已停用" : "正常"}
                          </StatusChip>
                        </td>
                        <td className="muted small">{formatTime(account.createdAt)}</td>
                        <td>
                          <div className="account-actions">
                            {!gateway && (
                              <button
                                className="btn ghost small"
                                type="button"
                                onClick={() => void resetPassword(account)}
                              >
                                重置密码
                              </button>
                            )}
                            <button
                              className={account.disabled ? "btn ghost small" : "btn danger small"}
                              type="button"
                              disabled={isSelf}
                              title={isSelf ? "不能停用当前登录账号" : undefined}
                              onClick={() => void updateAccount(account, { disabled: !account.disabled })}
                            >
                              {account.disabled ? "启用" : "停用"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
