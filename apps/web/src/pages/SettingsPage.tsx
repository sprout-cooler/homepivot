import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { EmptyState, Icon, PageHeader, StatusChip, domainIcon, formatTime } from "../components/ui";

interface Settings {
  url: string;
  mode: "live" | "mock";
  allowedTargets: string[];
  configured: boolean;
}

interface HaStatus {
  appVersion: string;
  mode: "live" | "mock";
  configured: boolean;
  url: string | null;
  haVersion: string | null;
  haVersionReason: string | null;
  entityCount: number;
  areaCount: number;
  lastSyncAt: string | null;
  probedAt: string | null;
  registryAvailable: boolean;
  registryReason: string | null;
  socket: {
    status: "idle" | "connecting" | "connected" | "reconnecting" | "unauthorized" | "disconnected";
    reconnectAttempts: number;
    lastError: string | null;
    lastErrorAt: string | null;
    connectedAt: string | null;
    lastMessageAt: string | null;
  };
  lastError: { scope: string; message: string; at: string } | null;
}

interface DiagnosticsReport {
  format: string;
  generatedAt: string;
  app: { version: string; imageTag: string | null; mode: string; gatewayPrefix: string | null };
  database: { schemaVersion: number; migrations: Array<{ version: number; name: string; appliedAt: string }> };
  ha: HaStatus;
  counts: { entities: number; commands: number; rules: number; audits: number };
  errors: Array<{ ts: string; level: string; scope: string; message: string }>;
  logs: { file: string; size: number; files: string[] };
}

type BackupSchedule = "off" | "daily" | "weekly" | "interval";

interface BackupFileInfo {
  name: string;
  path: string;
  size: number;
  version: string;
  createdAt: string;
  kind: "auto" | "manual";
}

interface BackupOverview {
  settings: {
    schedule: BackupSchedule;
    intervalHours: number;
    retention: number;
    directory: string | null;
  };
  directory: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  items: BackupFileInfo[];
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

interface AiSettings {
  provider: string;
  baseUrl: string;
  model: string;
  configured: boolean;
}

interface LocationSettings {
  latitude: number;
  longitude: number;
  timezone: string;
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

const socketLabels: Record<HaStatus["socket"]["status"], string> = {
  idle: "未启动",
  connecting: "连接中",
  connected: "已连接",
  reconnecting: "重连中",
  unauthorized: "未授权",
  disconnected: "已断开"
};

const socketTones: Record<HaStatus["socket"]["status"], "ok" | "warn" | "danger" | "muted"> = {
  idle: "muted",
  connecting: "warn",
  connected: "ok",
  reconnecting: "warn",
  unauthorized: "danger",
  disconnected: "danger"
};

function domainRank(domain: string): number {
  const index = domainOrder.indexOf(domain);
  return index === -1 ? domainOrder.length : index;
}

export function SettingsPage({ isAdmin = true }: { isAdmin?: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [mode, setMode] = useState<"live" | "mock">("mock");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [activeDomain, setActiveDomain] = useState("all");
  const [message, setMessage] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backup, setBackup] = useState<BackupOverview | null>(null);
  const [backupSchedule, setBackupSchedule] = useState<BackupSchedule>("off");
  const [backupInterval, setBackupInterval] = useState("24");
  const [backupRetention, setBackupRetention] = useState("7");
  const [backupDirectory, setBackupDirectory] = useState("");
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [aiProvider, setAiProvider] = useState("openai-compatible");
  const [aiBaseUrl, setAiBaseUrl] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [aiKey, setAiKey] = useState("");
  const [aiMessage, setAiMessage] = useState("");
  const [location, setLocation] = useState<LocationSettings | null>(null);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [timezone, setTimezone] = useState("Asia/Shanghai");
  const [locationMessage, setLocationMessage] = useState("");
  const [haStatus, setHaStatus] = useState<HaStatus | null>(null);
  const [selfCheckMessage, setSelfCheckMessage] = useState("");
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [diagnosticsMessage, setDiagnosticsMessage] = useState("");
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    void loadHaStatus();
    void loadBackups();
    api<AiSettings>("/settings/ai").then((value) => {
      setAi(value);
      setAiProvider(value.provider);
      setAiBaseUrl(value.baseUrl);
      setAiModel(value.model);
    }).catch((err) => setAiMessage(err instanceof Error ? err.message : "读取 AI 设置失败"));
    api<LocationSettings>("/settings/location").then((value) => {
      setLocation(value);
      setLatitude(String(value.latitude));
      setLongitude(String(value.longitude));
      setTimezone(value.timezone);
    }).catch((err) => setLocationMessage(err instanceof Error ? err.message : "读取位置设置失败"));
  }, [isAdmin]);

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

  async function loadHaStatus() {
    try {
      setHaStatus(await api<HaStatus>("/settings/ha/status"));
    } catch {
      // 自检信息读取失败不阻塞连接设置本身。
    }
  }

  async function runSelfCheck() {
    setSelfCheckMessage("");
    try {
      const result = await api<HaStatus & { ok: boolean }>("/settings/ha/self-check", { method: "POST", body: "{}" });
      setHaStatus(result);
      setSelfCheckMessage(
        result.ok
          ? "自检完成：连接正常"
          : `自检失败：${result.lastError?.message ?? "无法连接 Home Assistant"}`
      );
    } catch (err) {
      setSelfCheckMessage(err instanceof Error ? err.message : "自检失败");
    }
  }

  async function exportDiagnostics() {
    setDiagnosticsBusy(true);
    setDiagnosticsMessage("");
    try {
      const report = await api<DiagnosticsReport>("/diagnostics");
      setDiagnostics(report);
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `homepivot-diagnostics-${report.generatedAt.slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setDiagnosticsMessage("诊断包已导出，令牌、密钥等敏感字段已脱敏");
    } catch (err) {
      setDiagnosticsMessage(err instanceof Error ? err.message : "诊断包导出失败");
    } finally {
      setDiagnosticsBusy(false);
    }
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
      await loadHaStatus();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function saveAi() {
    try {
      const saved = await api<AiSettings>("/settings/ai", {
        method: "PUT",
        body: JSON.stringify({
          provider: aiProvider,
          baseUrl: aiBaseUrl,
          model: aiModel,
          apiKey: aiKey
        })
      });
      setAi(saved);
      setAiKey("");
      setAiMessage(saved.configured ? "AI 模型服务已保存" : "已保存，但服务地址与模型尚未填写完整");
    } catch (err) {
      setAiMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function saveLocation() {
    try {
      const saved = await api<LocationSettings>("/settings/location", {
        method: "PUT",
        body: JSON.stringify({
          latitude: Number(latitude),
          longitude: Number(longitude),
          timezone
        })
      });
      setLocation(saved);
      setLatitude(String(saved.latitude));
      setLongitude(String(saved.longitude));
      setLocationMessage("位置设置已保存，日出日落规则将按此时区计算");
    } catch (err) {
      setLocationMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  function applyBackupOverview(value: BackupOverview) {
    setBackup(value);
    setBackupSchedule(value.settings.schedule);
    setBackupInterval(String(value.settings.intervalHours));
    setBackupRetention(String(value.settings.retention));
    setBackupDirectory(value.settings.directory ?? "");
  }

  async function loadBackups() {
    try {
      applyBackupOverview(await api<BackupOverview>("/backups"));
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "读取备份列表失败");
    }
  }

  async function saveBackupSettings() {
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const saved = await api<BackupOverview>("/backups/settings", {
        method: "PUT",
        body: JSON.stringify({
          schedule: backupSchedule,
          intervalHours: Number(backupInterval),
          retention: Number(backupRetention),
          directory: backupDirectory.trim()
        })
      });
      applyBackupOverview(saved);
      setBackupMessage("备份设置已保存");
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "保存备份设置失败");
      await loadBackups();
    } finally {
      setBackupBusy(false);
    }
  }

  async function createBackupNow() {
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const file = await api<BackupFileInfo>("/backups", { method: "POST", body: "{}" });
      setBackupMessage(`备份已创建：${file.name}`);
      await loadBackups();
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "创建备份失败");
    } finally {
      setBackupBusy(false);
    }
  }

  async function restoreBackupItem(file: BackupFileInfo) {
    const first = window.confirm(
      `恢复备份会用备份内容覆盖当前本地账号、户型（含底图）、规则与连接设置，并注销所有会话。\n建议先导出当前备份。是否继续？`
    );
    if (!first) {
      return;
    }
    const second = window.confirm(`再次确认：立即用「${file.name}」覆盖当前数据？此操作不可撤销。`);
    if (!second) {
      return;
    }
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const result = await api<{ imported: { users: number; layouts: number; rules: number; image: boolean } }>(
        `/backups/${encodeURIComponent(file.name)}/restore`,
        { method: "POST", body: JSON.stringify({ confirm: "restore" }) }
      );
      setBackupMessage(
        `恢复完成：账号 ${result.imported.users}、户型 ${result.imported.layouts}、规则 ${result.imported.rules}${result.imported.image ? "、含底图" : ""}。请重新登录。`
      );
      window.setTimeout(() => window.location.reload(), 1500);
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "恢复备份失败");
    } finally {
      setBackupBusy(false);
    }
  }

  async function deleteBackupItem(file: BackupFileInfo) {
    if (!window.confirm(`删除备份「${file.name}」？`)) {
      return;
    }
    setBackupBusy(true);
    setBackupMessage("");
    try {
      await api(`/backups/${encodeURIComponent(file.name)}`, { method: "DELETE" });
      setBackupMessage("备份已删除");
      await loadBackups();
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "删除备份失败");
    } finally {
      setBackupBusy(false);
    }
  }

  async function exportBackup() {
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const bundle = await api<unknown>("/backup");
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `homepivot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupMessage("备份已导出");
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "导出失败");
    } finally {
      setBackupBusy(false);
    }
  }

  async function onImportSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) {
      return;
    }
    if (!window.confirm("导入会替换当前账号、户型、底图与规则，并让所有会话失效。确认继续？")) {
      return;
    }
    setBackupBusy(true);
    setBackupMessage("");
    try {
      const text = await file.text();
      const result = await api<{ imported: { users: number; layouts: number; rules: number; image: boolean } }>("/backup/import", {
        method: "POST",
        body: text
      });
      setBackupMessage(
        `导入完成：账号 ${result.imported.users}、户型 ${result.imported.layouts}、规则 ${result.imported.rules}${result.imported.image ? "、含底图" : ""}。请重新登录。`
      );
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "导入失败");
    } finally {
      setBackupBusy(false);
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

      {isAdmin && (
        <section className="panel form-panel self-check-panel">
          <div className="panel-head">
            <div>
              <h2>连接自检</h2>
              <p>用于判断问题出在令牌、地址还是网络：显示 HA 版本、实体与区域数、最近同步、实时通道与最近错误。</p>
            </div>
            <span className="panel-icon">
              <Icon name="shield" size={18} />
            </span>
          </div>
          {haStatus ? (
            <>
              <dl className="self-check-grid">
                <div>
                  <dt>HA 版本</dt>
                  <dd>{haStatus.haVersion ?? (haStatus.probedAt ? "读取失败" : "尚未检测")}</dd>
                </div>
                <div>
                  <dt>实体 / 区域</dt>
                  <dd>{haStatus.entityCount} / {haStatus.areaCount}</dd>
                </div>
                <div>
                  <dt>最近同步</dt>
                  <dd>{formatTime(haStatus.lastSyncAt)}</dd>
                </div>
                <div>
                  <dt>实时通道</dt>
                  <dd>
                    <StatusChip tone={haStatus.mode === "mock" ? "muted" : socketTones[haStatus.socket.status]}>
                      {haStatus.mode === "mock" ? "模拟模式" : socketLabels[haStatus.socket.status]}
                    </StatusChip>
                  </dd>
                </div>
                <div>
                  <dt>区域注册表</dt>
                  <dd>{haStatus.registryAvailable ? "已读取" : haStatus.probedAt ? "读取失败" : "尚未检测"}</dd>
                </div>
                <div>
                  <dt>运行版本</dt>
                  <dd>{haStatus.appVersion}</dd>
                </div>
              </dl>
              <div className="self-check-notes">
                <p>
                  <span>HA 地址</span>
                  <code>{haStatus.url ?? "未配置"}</code>
                </p>
                {!haStatus.registryAvailable && (
                  <p className="muted small">
                    区域注册表：{haStatus.registryReason ?? "尚未执行同步或自检"}。
                    {haStatus.probedAt
                      ? "实体同步仍会成功，区域显示为空；请使用管理员长期令牌并确认注册表接口可用。"
                      : "启动同步或点击「重新自检」后会自动检测。"}
                  </p>
                )}
                {!haStatus.haVersion && haStatus.haVersionReason && (
                  <p className="muted small">HA 版本：{haStatus.haVersionReason}</p>
                )}
                {haStatus.lastError ? (
                  <p className="notice-inline error">
                    最近一次错误（{haStatus.lastError.scope} · {formatTime(haStatus.lastError.at)}）：{haStatus.lastError.message}
                  </p>
                ) : (
                  <p className="muted small">暂无错误记录。</p>
                )}
                {haStatus.socket.lastError && (
                  <p className="muted small">
                    实时通道：{haStatus.socket.lastError}（已重试 {haStatus.socket.reconnectAttempts} 次）
                  </p>
                )}
              </div>
              <div className="form-actions">
                <button className="btn ghost small" type="button" onClick={() => void runSelfCheck()}>
                  <Icon name="refresh" size={15} />
                  重新自检
                </button>
                <button className="btn ghost small" type="button" disabled={diagnosticsBusy} onClick={() => void exportDiagnostics()}>
                  <Icon name="save" size={15} />
                  导出诊断包
                </button>
                {selfCheckMessage && (
                  <span className={selfCheckMessage.includes("完成") ? "notice-inline ok" : "notice-inline error"}>{selfCheckMessage}</span>
                )}
                {diagnosticsMessage && (
                  <span className={diagnosticsMessage.includes("已导出") ? "notice-inline ok" : "notice-inline error"}>{diagnosticsMessage}</span>
                )}
              </div>
              {diagnostics && (
                <div className="diagnostics-summary">
                  <strong>诊断包摘要</strong>
                  <p>
                    版本 {diagnostics.app.version} · 镜像 {diagnostics.app.imageTag ?? "未标注"} · 数据库 schema v
                    {diagnostics.database.schemaVersion}（{diagnostics.database.migrations.length} 条迁移）· 最近错误
                    {" "}{diagnostics.errors.length} 条 · 日志 {diagnostics.logs.files.length} 个文件
                  </p>
                  <small>{diagnostics.logs.file}</small>
                </div>
              )}
            </>
          ) : (
            <p className="muted small">正在读取自检信息…</p>
          )}
          <div className="form-actions self-check-save">
            <button className="btn" onClick={() => void save()} disabled={!settings}>
              <Icon name="save" size={15} />
              保存并测试连接
            </button>
            {message && (
              <span className={message.includes("已保存") ? "notice-inline ok" : "notice-inline error"}>{message}</span>
            )}
          </div>
        </section>
      )}

      {isAdmin && (
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>AI 模型服务</h2>
              <p>用于「规则」页按自然语言生成规则草稿；密钥只保存在服务端，不返回前端。</p>
            </div>
            <span className="panel-icon">
              <Icon name="bolt" size={18} />
            </span>
          </div>
          <div className="form-grid">
            <div className="field-row">
              <label className="field">
                <span>服务类型</span>
                <select value={aiProvider} onChange={(event) => setAiProvider(event.target.value)}>
                  <option value="openai-compatible">OpenAI 兼容</option>
                </select>
              </label>
              <label className="field">
                <span>模型</span>
                <input
                  value={aiModel}
                  onChange={(event) => setAiModel(event.target.value)}
                  placeholder="例如：gpt-4o-mini"
                />
              </label>
            </div>
            <label className="field">
              <span>服务地址</span>
              <input
                value={aiBaseUrl}
                onChange={(event) => setAiBaseUrl(event.target.value)}
                placeholder="https://api.openai.com/v1"
              />
              <small>填写兼容 /chat/completions 的 API 根地址，不要带末尾斜杠。</small>
            </label>
            <label className="field">
              <span>API Key</span>
              <input
                type="password"
                value={aiKey}
                onChange={(event) => setAiKey(event.target.value)}
                placeholder={ai?.configured ? "留空表示保持原密钥" : "粘贴密钥（本地无鉴权服务可留空）"}
              />
              <small>留空表示保持现有密钥；密钥不会返回前端。</small>
            </label>
            <div className="form-actions">
              <button className="btn" type="button" onClick={() => void saveAi()}>
                <Icon name="save" size={15} />
                保存 AI 设置
              </button>
              {ai && (
                <StatusChip tone={ai.configured ? "ok" : "warn"}>
                  {ai.configured ? "已配置" : "待配置"}
                </StatusChip>
              )}
              {aiMessage && (
                <span className={aiMessage.includes("已保存") ? "notice-inline ok" : "notice-inline error"}>{aiMessage}</span>
              )}
            </div>
          </div>
        </section>
      )}

      {isAdmin && (
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>位置与时区</h2>
              <p>日出 / 日落规则需要本地经纬度；时区用于把「每天固定时间」换算到正确时刻。</p>
            </div>
            <span className="panel-icon">
              <Icon name="sun" size={18} />
            </span>
          </div>
          <div className="form-grid">
            <div className="field-row">
              <label className="field">
                <span>纬度</span>
                <input value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="例如：31.23" />
              </label>
              <label className="field">
                <span>经度</span>
                <input value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="例如：121.47" />
              </label>
              <label className="field">
                <span>IANA 时区</span>
                <input value={timezone} onChange={(event) => setTimezone(event.target.value)} placeholder="Asia/Shanghai" />
              </label>
            </div>
            <small>纬度范围 -90 到 90，经度范围 -180 到 180；时区示例：Asia/Shanghai、America/New_York。</small>
            <div className="form-actions">
              <button className="btn" type="button" onClick={() => void saveLocation()}>
                <Icon name="save" size={15} />
                保存位置设置
              </button>
              {location && (
                <StatusChip tone={location.configured ? "ok" : "warn"}>
                  {location.configured ? "已配置" : "使用默认位置"}
                </StatusChip>
              )}
              {locationMessage && (
                <span className={locationMessage.includes("已保存") ? "notice-inline ok" : "notice-inline error"}>{locationMessage}</span>
              )}
            </div>
          </div>
        </section>
      )}

      {isAdmin && (
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>备份与迁移</h2>
              <p>自动备份在服务端按周期执行，不依赖浏览器在线；备份包含本地账号密码摘要，请存放在 NAS 私有目录。</p>
            </div>
            <span className="panel-icon">
              <Icon name="save" size={18} />
            </span>
          </div>

          <div className="backup-settings-grid">
            <label className="field">
              <span>自动备份周期</span>
              <select value={backupSchedule} onChange={(event) => setBackupSchedule(event.target.value as BackupSchedule)}>
                <option value="off">关闭</option>
                <option value="daily">每天</option>
                <option value="weekly">每周</option>
                <option value="interval">自定义间隔</option>
              </select>
            </label>
            {backupSchedule === "interval" && (
              <label className="field">
                <span>间隔小时（1–168）</span>
                <input type="number" min="1" max="168" value={backupInterval} onChange={(event) => setBackupInterval(event.target.value)} />
              </label>
            )}
            <label className="field">
              <span>保留份数（1–50）</span>
              <input type="number" min="1" max="50" value={backupRetention} onChange={(event) => setBackupRetention(event.target.value)} />
            </label>
            <label className="field backup-directory-field">
              <span>保存目录</span>
              <input
                value={backupDirectory}
                placeholder="留空使用数据卷内 backups 目录"
                onChange={(event) => setBackupDirectory(event.target.value)}
              />
            </label>
          </div>
          <p className="notice-inline warn">
            备份文件包含本地账号密码摘要，建议保存在 NAS 私有目录，不要放在公开共享目录或网盘同步目录。
          </p>
          <div className="backup-actions">
            <button className="btn small" disabled={backupBusy} onClick={() => void saveBackupSettings()}>
              保存备份设置
            </button>
            <button className="btn ghost small" disabled={backupBusy} onClick={() => void createBackupNow()}>
              <Icon name="save" size={15} />
              立即备份
            </button>
            <button className="btn ghost small" disabled={backupBusy} onClick={() => void exportBackup()}>
              导出 JSON
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              onChange={(event) => void onImportSelected(event)}
            />
            <button className="btn ghost small" disabled={backupBusy} onClick={() => importRef.current?.click()}>
              导入 JSON
            </button>
            {backupMessage && (
              <span className={/已保存|已创建|已删除|完成|已导出/.test(backupMessage) ? "notice-inline ok" : "notice-inline error"}>
                {backupMessage}
              </span>
            )}
          </div>

          <div className="backup-list">
            <div className="backup-list-head">
              <strong>备份列表</strong>
              <small>
                目录 <code>{backup?.directory ?? "读取中…"}</code>
                {backup?.lastRunAt ? ` · 上次 ${formatTime(backup.lastRunAt)}` : ""}
                {backup?.nextRunAt ? ` · 下次自动备份 ${formatTime(backup.nextRunAt)}` : ""}
              </small>
            </div>
            {backup && backup.items.length > 0 ? (
              <div className="backup-rows">
                {backup.items.map((file) => (
                  <div className="backup-row" key={file.name}>
                    <div className="backup-row-main">
                      <strong>{formatTime(file.createdAt)}</strong>
                      <small>
                        {file.kind === "auto" ? "自动备份" : "手动备份"} · 来源版本 {file.version} · {formatSize(file.size)}
                      </small>
                      <code>{file.path}</code>
                    </div>
                    <div className="backup-row-actions">
                      <button className="btn ghost small" disabled={backupBusy} onClick={() => void restoreBackupItem(file)}>
                        恢复
                      </button>
                      <button className="btn ghost small danger" disabled={backupBusy} onClick={() => void deleteBackupItem(file)}>
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">暂无备份。可点「立即备份」创建，或启用自动备份。</p>
            )}
          </div>

          <small className="muted">
            恢复会覆盖当前本地账号、户型（含底图）、规则与连接设置，并注销全部会话，需二次确认；网关账号由 fnOS 维护，不受影响。
          </small>
        </section>
      )}

      {!isAdmin && (
        <div className="form-actions">
          <button className="btn" onClick={() => void save()} disabled={!settings}>
            <Icon name="save" size={15} />
            保存并测试连接
          </button>
          {message && (
            <span className={message.includes("已保存") ? "notice-inline ok" : "notice-inline error"}>{message}</span>
          )}
        </div>
      )}
    </div>
  );
}
