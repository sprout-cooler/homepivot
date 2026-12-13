import { useEffect, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";
import { EmptyState, Icon, LiveBadge, PageHeader, StatusChip, formatTime, type Tone } from "../components/ui";

interface Entity {
  id: string;
  name: string;
  domain: string;
  area: string | null;
}

interface SceneAction {
  entityId: string;
  service: string;
  params: Record<string, unknown>;
}

interface Scene {
  id: string;
  name: string;
  sortOrder: number;
  actions: SceneAction[];
  createdAt: string;
  updatedAt: string;
}

interface SceneActionResult {
  entityId: string;
  service: string;
  status: string;
  detail: string;
  ticketId: string;
}

interface SceneRun {
  id: string;
  sceneId: string;
  sceneName: string;
  status: "completed" | "partial" | "failed";
  detail: string;
  results: SceneActionResult[];
  createdAt: string;
}

interface FormAction {
  entityId: string;
  service: string;
  paramsText: string;
}

interface SceneForm {
  id: string | null;
  name: string;
  actions: FormAction[];
}

const statusLabels: Record<SceneRun["status"], string> = {
  completed: "已完成",
  partial: "部分完成",
  failed: "执行失败"
};

const statusTones: Record<SceneRun["status"], Tone> = {
  completed: "ok",
  partial: "warn",
  failed: "danger"
};

const commandLabels: Record<string, string> = {
  confirmed: "已确认",
  accepted: "已受理",
  rejected: "已拒绝",
  failed: "失败",
  unconfirmed: "未确认"
};

function emptyAction(): FormAction {
  return { entityId: "", service: "", paramsText: "{}" };
}

function formatParams(params: Record<string, unknown>): string {
  return Object.keys(params).length > 0 ? JSON.stringify(params) : "{}";
}

export function ScenesPage({ isAdmin }: { isAdmin: boolean }) {
  const { client } = useLive();
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [form, setForm] = useState<SceneForm | null>(null);
  const [message, setMessage] = useState("");
  const [runs, setRuns] = useState<Record<string, SceneRun>>({});
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const [sceneList, entityList] = await Promise.all([
        api<Scene[]>("/scenes"),
        api<Entity[]>("/entities")
      ]);
      setScenes(sceneList);
      setEntities(entityList);
      if (isAdmin) {
        const recent = await api<SceneRun[]>("/scene-runs?limit=30");
        const latest: Record<string, SceneRun> = {};
        for (const run of recent) {
          if (!latest[run.sceneId]) {
            latest[run.sceneId] = run;
          }
        }
        setRuns((current) => ({ ...latest, ...current }));
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "加载场景失败");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "scenes") {
        void load();
      }
      if (event.type === "resync") {
        void load();
      }
      if (event.type === "scene-run" && event.run) {
        const run = event.run as SceneRun;
        setRuns((current) => ({ ...current, [run.sceneId]: run }));
      }
    });
  }, [client]);

  function startCreate() {
    setMessage("");
    setForm({ id: null, name: "", actions: [emptyAction()] });
  }

  function startEdit(scene: Scene) {
    setMessage("");
    setForm({
      id: scene.id,
      name: scene.name,
      actions: scene.actions.map((action) => ({
        entityId: action.entityId,
        service: action.service,
        paramsText: formatParams(action.params)
      }))
    });
  }

  function updateAction(index: number, patch: Partial<FormAction>) {
    if (!form) {
      return;
    }
    setForm({
      ...form,
      actions: form.actions.map((action, current) => (current === index ? { ...action, ...patch } : action))
    });
  }

  function removeAction(index: number) {
    if (!form) {
      return;
    }
    setForm({ ...form, actions: form.actions.filter((_, current) => current !== index) });
  }

  async function save() {
    if (!form) {
      return;
    }
    const name = form.name.trim();
    if (!name) {
      setMessage("场景名称不能为空");
      return;
    }
    if (form.actions.length === 0) {
      setMessage("场景至少需要一个动作");
      return;
    }
    const actions: SceneAction[] = [];
    for (const [index, action] of form.actions.entries()) {
      if (!action.entityId || !action.service.trim()) {
        setMessage(`第 ${index + 1} 个动作缺少实体或服务`);
        return;
      }
      let params: unknown;
      try {
        params = JSON.parse(action.paramsText || "{}");
      } catch {
        setMessage(`第 ${index + 1} 个动作的参数不是合法 JSON`);
        return;
      }
      if (typeof params !== "object" || params === null || Array.isArray(params)) {
        setMessage(`第 ${index + 1} 个动作的参数必须是 JSON 对象`);
        return;
      }
      actions.push({ entityId: action.entityId, service: action.service.trim(), params: params as Record<string, unknown> });
    }
    setBusy(true);
    try {
      if (form.id) {
        await api(`/scenes/${form.id}`, { method: "PUT", body: JSON.stringify({ name, actions }) });
        setMessage("场景已更新");
      } else {
        await api("/scenes", { method: "POST", body: JSON.stringify({ name, actions }) });
        setMessage("场景已创建");
      }
      setForm(null);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存场景失败");
    } finally {
      setBusy(false);
    }
  }

  async function remove(scene: Scene) {
    if (!window.confirm(`删除场景「${scene.name}」？`)) {
      return;
    }
    try {
      await api(`/scenes/${scene.id}`, { method: "DELETE" });
      setMessage(`场景「${scene.name}」已删除`);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "删除场景失败");
    }
  }

  async function run(scene: Scene) {
    setBusy(true);
    setMessage("");
    try {
      const result = await api<SceneRun>(`/scenes/${scene.id}/run`, { method: "POST", body: "{}" });
      setRuns((current) => ({ ...current, [scene.id]: result }));
      setMessage(`场景「${scene.name}」${statusLabels[result.status]}：${result.detail}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "执行场景失败");
    } finally {
      setBusy(false);
    }
  }

  async function move(scene: Scene, direction: -1 | 1) {
    const index = scenes.findIndex((item) => item.id === scene.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= scenes.length) {
      return;
    }
    const ids = scenes.map((item) => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    try {
      const ordered = await api<Scene[]>("/scenes/order", { method: "PUT", body: JSON.stringify({ ids }) });
      setScenes(ordered);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "调整顺序失败");
    }
  }

  const entityLabel = (id: string) => {
    const entity = entities.find((item) => item.id === id);
    if (!entity) {
      return id;
    }
    return entity.area ? `${entity.name}（${entity.area}）` : entity.name;
  };

  return (
    <div className="stack">
      <PageHeader
        eyebrow="一键编排"
        title="场景"
        subtitle="把多个设备动作打包成一键执行，动作与规则共用同一套命令执行器与白名单。"
        actions={
          <div className="header-actions">
            <LiveBadge />
            {isAdmin && (
              <button className="btn" type="button" onClick={startCreate}>
                <Icon name="scene" size={16} />
                新建场景
              </button>
            )}
          </div>
        }
      />
      {message && <p className={message.includes("失败") ? "notice error" : "notice ok"}>{message}</p>}

      {form && (
        <section className="panel form-panel scene-form">
          <div className="panel-head">
            <div>
              <h2>{form.id ? "编辑场景" : "新建场景"}</h2>
              <p>动作按顺序依次执行；每一步都会回读确认，结果写入执行记录与审计。</p>
            </div>
            <span className="panel-icon">
              <Icon name="scene" size={18} />
            </span>
          </div>
          <label className="field">
            <span>场景名称</span>
            <input
              value={form.name}
              maxLength={60}
              placeholder="例如：回家、离家、晚安"
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <div className="scene-action-list">
            {form.actions.map((action, index) => (
              <div className="scene-action-row" key={index}>
                <label className="field">
                  <span>设备</span>
                  <select value={action.entityId} onChange={(event) => updateAction(index, { entityId: event.target.value })}>
                    <option value="">选择设备</option>
                    {entities.map((entity) => (
                      <option key={entity.id} value={entity.id}>
                        {entity.area ? `${entity.name}（${entity.area}）` : entity.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>动作</span>
                  <input
                    value={action.service}
                    placeholder="例如 light.turn_on"
                    onChange={(event) => updateAction(index, { service: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span>参数 JSON</span>
                  <textarea
                    value={action.paramsText}
                    onChange={(event) => updateAction(index, { paramsText: event.target.value })}
                  />
                </label>
                <button
                  className="icon-btn scene-action-remove"
                  type="button"
                  title="移除动作"
                  aria-label="移除动作"
                  disabled={form.actions.length === 1}
                  onClick={() => removeAction(index)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="form-actions">
            <button className="btn ghost small" type="button" onClick={() => setForm({ ...form, actions: [...form.actions, emptyAction()] })}>
              <Icon name="bolt" size={15} />
              添加动作
            </button>
            <button className="btn" type="button" disabled={busy} onClick={() => void save()}>
              {form.id ? "保存修改" : "创建场景"}
            </button>
            <button className="btn ghost" type="button" onClick={() => setForm(null)}>
              取消
            </button>
          </div>
        </section>
      )}

      {scenes.length === 0 ? (
        <EmptyState
          icon="scene"
          title="还没有场景"
          hint={isAdmin ? "点右上角「新建场景」把常用设备动作打包成一键执行。" : "管理员创建场景后可以在这里查看。"}
        />
      ) : (
        <div className="scene-grid">
          {scenes.map((scene, index) => {
            const runResult = runs[scene.id];
            return (
              <section className="panel scene-card" key={scene.id}>
                <div className="scene-card-head">
                  <div>
                    <h3>{scene.name}</h3>
                    <p>{scene.actions.length} 个动作 · 更新于 {formatTime(scene.updatedAt)}</p>
                  </div>
                  {isAdmin && (
                    <div className="scene-order">
                      <button
                        className="icon-btn"
                        type="button"
                        title="上移"
                        aria-label="上移"
                        disabled={index === 0}
                        onClick={() => void move(scene, -1)}
                      >
                        ↑
                      </button>
                      <button
                        className="icon-btn"
                        type="button"
                        title="下移"
                        aria-label="下移"
                        disabled={index === scenes.length - 1}
                        onClick={() => void move(scene, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  )}
                </div>
                <ol className="scene-action-summary">
                  {scene.actions.map((action, actionIndex) => (
                    <li key={`${scene.id}-${actionIndex}`}>
                      <span>{entityLabel(action.entityId)}</span>
                      <code>{action.service}</code>
                    </li>
                  ))}
                </ol>
                {runResult && (
                  <div className="scene-run-result">
                    <StatusChip tone={statusTones[runResult.status]}>{statusLabels[runResult.status]}</StatusChip>
                    <span>{runResult.detail}</span>
                    <ul>
                      {runResult.results.map((result) => (
                        <li key={result.ticketId}>
                          <span>{entityLabel(result.entityId)}</span>
                          <StatusChip tone={result.status === "confirmed" ? "ok" : result.status === "rejected" || result.status === "failed" ? "danger" : "warn"}>
                            {commandLabels[result.status] ?? result.status}
                          </StatusChip>
                          <small>{result.detail}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="form-actions">
                  {isAdmin ? (
                    <>
                      <button className="btn small" type="button" disabled={busy} onClick={() => void run(scene)}>
                        一键执行
                      </button>
                      <button className="btn ghost small" type="button" onClick={() => startEdit(scene)}>
                        编辑
                      </button>
                      <button className="btn ghost small danger" type="button" onClick={() => void remove(scene)}>
                        删除
                      </button>
                    </>
                  ) : (
                    <span className="muted small">仅管理员可执行场景</span>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
