import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";
import {
  EmptyState,
  Icon,
  LiveBadge,
  PageHeader,
  StatusChip,
  formatTime,
  type Tone
} from "../components/ui";

interface Entity { id: string; name: string; domain: string }
interface Rule {
  id: string;
  name: string;
  condition: { entityId: string; operator: string; value: string | number };
  action: { entityId: string; service: string; params: Record<string, unknown> };
  mode: "suggest" | "auto";
  enabled: boolean;
  grantedBy: string | null;
}
interface RuleRun { id: string; ruleId: string; status: string; detail: string; createdAt?: string }
interface DraftRule {
  name: string;
  condition: { entityId: string; operator: string; value: string | number };
  action: { entityId: string; service: string; params: Record<string, unknown> };
}

const operatorLabels: Record<string, string> = {
  eq: "等于",
  neq: "不等于",
  gt: "大于",
  lt: "小于"
};

const runLabels: Record<string, string> = {
  suggested: "已建议",
  executed: "已执行",
  blocked: "已阻止",
  error: "执行异常"
};

const runTones: Record<string, Tone> = {
  suggested: "accent",
  executed: "ok",
  blocked: "danger",
  error: "danger"
};

export function RulesPage({ isAdmin }: { isAdmin: boolean }) {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [runs, setRuns] = useState<RuleRun[]>([]);
  const [name, setName] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [operator, setOperator] = useState("eq");
  const [value, setValue] = useState("on");
  const [actionId, setActionId] = useState("");
  const [service, setService] = useState("light.turn_on");
  const [params, setParams] = useState("{}");
  const [message, setMessage] = useState("");
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [description, setDescription] = useState("");
  const [draft, setDraft] = useState<DraftRule | null>(null);
  const [draftParams, setDraftParams] = useState("{}");
  const [draftMessage, setDraftMessage] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const { client } = useLive();

  const load = useCallback(async () => {
    try {
      const [e, r, runList] = await Promise.all([
        api<Entity[]>("/entities"),
        api<Rule[]>("/rules"),
        api<RuleRun[]>("/rule-runs")
      ]);
      setEntities(e);
      setRules(r);
      setRuns(runList);
      setConditionId(e[0]?.id ?? "");
      setActionId(e[0]?.id ?? "");
      if (isAdmin) {
        try {
          const ai = await api<{ configured: boolean }>("/settings/ai");
          setAiConfigured(ai.configured);
        } catch {
          // 状态未知时仍允许尝试生成，由接口返回明确原因。
          setAiConfigured(null);
        }
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, [isAdmin]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "rule-run") {
        const run: RuleRun = {
          id: `${String(event.ruleId)}-${String(event.status)}-${Date.now()}`,
          ruleId: String(event.ruleId ?? ""),
          status: String(event.status ?? "suggested") as RuleRun["status"],
          detail: String(event.detail ?? ""),
          createdAt: new Date().toISOString()
        };
        setRuns((current) => [run, ...current].slice(0, 100));
        return;
      }
      if (event.type === "resync") {
        void load();
      }
    });
  }, [client, load]);

  async function create() {
    try {
      await api("/rules", {
        method: "POST",
        body: JSON.stringify({
          name: name || "未命名规则",
          condition: { entityId: conditionId, operator, value: Number.isNaN(Number(value)) ? value : Number(value) },
          action: { entityId: actionId, service, params: JSON.parse(params) }
        })
      });
      setMessage("规则已创建，默认仅建议");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "创建失败");
    }
  }

  async function generateDraft() {
    setDraftBusy(true);
    setDraftMessage("");
    try {
      const result = await api<DraftRule>("/rules/draft", {
        method: "POST",
        body: JSON.stringify({ text: description })
      });
      setDraft(result);
      setDraftParams(JSON.stringify(result.action.params ?? {}, null, 2));
      setDraftMessage("草稿已生成，请确认或修改后保存");
    } catch (err) {
      setDraft(null);
      setDraftMessage(err instanceof Error ? err.message : "生成草稿失败");
    } finally {
      setDraftBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft) {
      return;
    }
    const name = draft.name.trim();
    const rawValue = String(draft.condition.value).trim();
    if (!name) {
      setDraftMessage("规则名称不能为空");
      return;
    }
    if (!draft.condition.entityId || !draft.action.entityId || !draft.action.service.trim()) {
      setDraftMessage("草稿缺少触发实体、执行实体或服务");
      return;
    }
    if (!rawValue) {
      setDraftMessage("比较值不能为空");
      return;
    }
    let parsedParams: Record<string, unknown>;
    try {
      const parsed = JSON.parse(draftParams) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("params");
      }
      parsedParams = parsed as Record<string, unknown>;
    } catch {
      setDraftMessage("参数必须是 JSON 对象");
      return;
    }
    try {
      await api("/rules", {
        method: "POST",
        body: JSON.stringify({
          name,
          condition: {
            entityId: draft.condition.entityId,
            operator: draft.condition.operator,
            value: Number.isNaN(Number(rawValue)) ? rawValue : Number(rawValue)
          },
          action: {
            entityId: draft.action.entityId,
            service: draft.action.service.trim(),
            params: parsedParams
          }
        })
      });
      setDraft(null);
      setDescription("");
      setDraftMessage("规则已保存，默认仅建议");
      await load();
    } catch (err) {
      setDraftMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function grant(id: string) {
    await api(`/rules/${id}/grant`, { method: "POST", body: "{}" });
    await load();
  }

  async function remove(id: string) {
    await api(`/rules/${id}`, { method: "DELETE" });
    await load();
  }

  const entityName = (id: string) => entities.find((entity) => entity.id === id)?.name ?? id;
  const ruleName = (id: string) => rules.find((rule) => rule.id === id)?.name ?? id;

  return (
    <div className="stack">
      <PageHeader
        eyebrow="自动化"
        title="规则"
        subtitle="基于实体状态编排建议与自动执行，所有自动行为都需要显式授权。"
        actions={<LiveBadge />}
      />
      {message && <p className={message.includes("已创建") ? "notice ok" : "notice"}>{message}</p>}

      {isAdmin && (
        <section className="panel form-panel">
          <div className="panel-head">
            <div>
              <h2>AI 生成规则草稿</h2>
              <p>用自然语言描述规则，结合当前已同步实体生成草稿；确认前不会写入规则。</p>
            </div>
            <span className="panel-icon">
              <Icon name="bolt" size={18} />
            </span>
          </div>
          {aiConfigured === false && (
            <p className="notice error">
              尚未配置 AI 模型服务。请前往「连接设置 → AI 模型服务」填写服务地址与模型后再使用。
            </p>
          )}
          <div className="form-grid">
            <label className="field">
              <span>规则描述</span>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="例如：卧室温度高于 28 度时，把卧室风扇打开"
              />
            </label>
            <div className="form-actions">
              <button
                className="btn"
                type="button"
                disabled={draftBusy || !description.trim() || aiConfigured === false}
                onClick={() => void generateDraft()}
              >
                <Icon name="bolt" size={15} />
                {draftBusy ? "生成中…" : "生成草稿"}
              </button>
              {draft && <span className="muted small">草稿不会自动保存</span>}
            </div>
            {draftMessage && (
              <p className={draftMessage.includes("已生成") || draftMessage.includes("已保存") ? "notice ok" : "notice error"}>
                {draftMessage}
              </p>
            )}
          </div>

          {draft && (
            <div className="form-grid">
              <label className="field">
                <span>规则名称</span>
                <input
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>触发实体</span>
                  <select
                    value={draft.condition.entityId}
                    onChange={(event) => setDraft({
                      ...draft,
                      condition: { ...draft.condition, entityId: event.target.value }
                    })}
                  >
                    {!entities.some((entity) => entity.id === draft.condition.entityId) && (
                      <option value={draft.condition.entityId}>{draft.condition.entityId}</option>
                    )}
                    {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>条件</span>
                  <select
                    value={draft.condition.operator}
                    onChange={(event) => setDraft({
                      ...draft,
                      condition: { ...draft.condition, operator: event.target.value }
                    })}
                  >
                    <option value="eq">等于</option>
                    <option value="neq">不等于</option>
                    <option value="gt">大于</option>
                    <option value="lt">小于</option>
                  </select>
                </label>
                <label className="field">
                  <span>比较值</span>
                  <input
                    value={String(draft.condition.value)}
                    onChange={(event) => setDraft({
                      ...draft,
                      condition: { ...draft.condition, value: event.target.value }
                    })}
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field">
                  <span>执行实体</span>
                  <select
                    value={draft.action.entityId}
                    onChange={(event) => setDraft({
                      ...draft,
                      action: { ...draft.action, entityId: event.target.value }
                    })}
                  >
                    {!entities.some((entity) => entity.id === draft.action.entityId) && (
                      <option value={draft.action.entityId}>{draft.action.entityId}</option>
                    )}
                    {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>服务</span>
                  <input
                    value={draft.action.service}
                    onChange={(event) => setDraft({
                      ...draft,
                      action: { ...draft.action, service: event.target.value }
                    })}
                  />
                </label>
                <label className="field">
                  <span>参数 JSON</span>
                  <textarea value={draftParams} onChange={(event) => setDraftParams(event.target.value)} />
                </label>
              </div>
              <div className="form-actions">
                <button className="btn" type="button" onClick={() => void saveDraft()}>
                  确认保存
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setDraftMessage("");
                  }}
                >
                  放弃草稿
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className={isAdmin ? "rules-layout with-form" : "rules-layout"}>
        {isAdmin && (
          <section className="panel form-panel">
            <div className="panel-head">
              <div>
                <h2>新建规则</h2>
                <p>规则创建后默认只给出建议，需要管理员授权才会自动执行</p>
              </div>
            </div>
            <form
              className="form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <label className="field">
                <span>规则名称</span>
                <input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：回家自动开灯" />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>触发实体</span>
                  <select value={conditionId} onChange={(event) => setConditionId(event.target.value)}>
                    {entities.length === 0 && <option value="">暂无实体</option>}
                    {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>条件</span>
                  <select value={operator} onChange={(event) => setOperator(event.target.value)}>
                    <option value="eq">等于</option>
                    <option value="neq">不等于</option>
                    <option value="gt">大于</option>
                    <option value="lt">小于</option>
                  </select>
                </label>
                <label className="field">
                  <span>比较值</span>
                  <input value={value} onChange={(event) => setValue(event.target.value)} />
                </label>
              </div>
              <div className="field-row">
                <label className="field">
                  <span>执行实体</span>
                  <select value={actionId} onChange={(event) => setActionId(event.target.value)}>
                    {entities.length === 0 && <option value="">暂无实体</option>}
                    {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>服务</span>
                  <input value={service} onChange={(event) => setService(event.target.value)} />
                </label>
                <label className="field">
                  <span>参数 JSON</span>
                  <input value={params} onChange={(event) => setParams(event.target.value)} />
                </label>
              </div>
              <button className="btn" type="submit">
                <Icon name="bolt" size={15} />
                创建规则
              </button>
            </form>
          </section>
        )}

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>规则列表</h2>
              <p>条件触发后按授权状态执行或给出建议</p>
            </div>
            <span className="count-pill">{rules.length}</span>
          </div>
          {rules.length === 0 ? (
            <EmptyState
              icon="rules"
              title="还没有规则"
              hint={isAdmin ? "在左侧填写触发条件与执行动作，创建第一条自动化规则。" : "管理员创建规则后，这里会展示条件与执行链路。"}
            />
          ) : (
            <div className="rule-list">
              {rules.map((rule) => (
                <article className="rule-card" key={rule.id}>
                  <div className="rule-head">
                    <div className="rule-title">
                      <h3>{rule.name}</h3>
                      <StatusChip tone={rule.grantedBy ? "ok" : "muted"}>
                        {rule.grantedBy ? `自动执行 · ${rule.grantedBy}` : "仅建议"}
                      </StatusChip>
                    </div>
                    {isAdmin && (
                      <div className="rule-actions">
                        {!rule.grantedBy && (
                          <button className="btn ghost small" onClick={() => void grant(rule.id)}>
                            授权自动执行
                          </button>
                        )}
                        <button className="btn danger small" onClick={() => void remove(rule.id)}>
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="rule-flow">
                    <div className="flow-node">
                      <span className="flow-label">当</span>
                      <strong>{entityName(rule.condition.entityId)}</strong>
                      <span className="flow-detail">
                        {operatorLabels[rule.condition.operator] ?? rule.condition.operator} {String(rule.condition.value)}
                      </span>
                    </div>
                    <span className="flow-arrow" aria-hidden="true">→</span>
                    <div className="flow-node accent">
                      <span className="flow-label">则</span>
                      <strong>{rule.action.service}</strong>
                      <span className="flow-detail">作用于 {entityName(rule.action.entityId)}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>运行记录</h2>
            <p>规则最近一次触发、执行或拦截的结果</p>
          </div>
          <span className="count-pill">{runs.length}</span>
        </div>
        {runs.length === 0 ? (
          <EmptyState icon="clock" title="暂无运行记录" hint="规则被触发后，执行结果会实时追加到这里。" />
        ) : (
          <ol className="timeline">
            {runs.map((run) => {
              const tone = runTones[run.status] ?? "muted";
              return (
                <li className="timeline-item" key={run.id}>
                  <span className={`timeline-dot tone-${tone}`} aria-hidden="true" />
                  <div className="timeline-body">
                    <div className="timeline-head">
                      <strong>{ruleName(run.ruleId)}</strong>
                      <StatusChip tone={tone}>{runLabels[run.status] ?? run.status}</StatusChip>
                      {run.createdAt && <time className="muted small">{formatTime(run.createdAt)}</time>}
                    </div>
                    <p>{run.detail || "无详细信息"}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
