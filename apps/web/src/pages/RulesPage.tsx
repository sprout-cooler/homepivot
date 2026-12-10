import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";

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
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, []);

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

  async function grant(id: string) {
    await api(`/rules/${id}/grant`, { method: "POST", body: "{}" });
    await load();
  }

  async function remove(id: string) {
    await api(`/rules/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div>
      <h1>规则</h1>
      {message && <p className="muted">{message}</p>}
      {isAdmin && (
        <div className="card grid">
          <input placeholder="规则名称" value={name} onChange={(event) => setName(event.target.value)} />
          <div className="row">
            <select value={conditionId} onChange={(event) => setConditionId(event.target.value)}>
              {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
            </select>
            <select value={operator} onChange={(event) => setOperator(event.target.value)}>
              <option value="eq">等于</option>
              <option value="neq">不等于</option>
              <option value="gt">大于</option>
              <option value="lt">小于</option>
            </select>
            <input value={value} onChange={(event) => setValue(event.target.value)} />
          </div>
          <div className="row">
            <select value={actionId} onChange={(event) => setActionId(event.target.value)}>
              {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
            </select>
            <input value={service} onChange={(event) => setService(event.target.value)} />
            <input value={params} onChange={(event) => setParams(event.target.value)} />
          </div>
          <button onClick={() => void create()}>创建规则</button>
        </div>
      )}
      <div className="card">
        <table>
          <thead><tr><th>名称</th><th>条件</th><th>动作</th><th>模式</th><th>操作</th></tr></thead>
          <tbody>
            {rules.map((rule) => (
              <tr key={rule.id}>
                <td>{rule.name}</td>
                <td>{rule.condition.entityId} {rule.condition.operator} {String(rule.condition.value)}</td>
                <td>{rule.action.service} → {rule.action.entityId}</td>
                <td>{rule.grantedBy ? `自动执行（${rule.grantedBy}）` : "仅建议"}</td>
                <td>
                  <div className="row">
                    {isAdmin && !rule.grantedBy && <button onClick={() => void grant(rule.id)}>授权</button>}
                    {isAdmin && <button className="danger" onClick={() => void remove(rule.id)}>删除</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <strong>运行记录</strong>
        <table>
          <thead><tr><th>规则</th><th>状态</th><th>详情</th></tr></thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}><td>{run.ruleId}</td><td>{run.status}</td><td>{run.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
