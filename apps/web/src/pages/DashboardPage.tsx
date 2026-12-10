import { useEffect, useState } from "react";
import { api } from "../api";

interface Health { status: string; mode: string; gatewayPrefix: string | null }
interface Entity { id: string }
interface Command { id: string; status: string; detail: string; entityId: string }

export function DashboardPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [entityCount, setEntityCount] = useState(0);
  const [commands, setCommands] = useState<Command[]>([]);

  useEffect(() => {
    void Promise.all([
      api<Health>("/health"),
      api<Entity[]>("/entities"),
      api<Command[]>("/commands")
    ]).then(([h, e, c]) => {
      setHealth(h);
      setEntityCount(e.length);
      setCommands(c.slice(0, 5));
    }).catch(() => undefined);
  }, []);

  return (
    <div>
      <h1>概览</h1>
      <div className="grid">
        <div className="card">
          <strong>服务状态</strong>
          <p>{health ? `${health.status} · ${health.mode} 模式` : "读取中"}</p>
          <p className="muted">网关前缀：{health?.gatewayPrefix ?? "根路径"}</p>
        </div>
        <div className="card">
          <strong>设备实体</strong>
          <p>{entityCount} 个</p>
        </div>
        <div className="card">
          <strong>最近命令</strong>
          {commands.length === 0 ? <p className="muted">暂无命令记录</p> : (
            <table>
              <thead><tr><th>设备</th><th>状态</th><th>详情</th></tr></thead>
              <tbody>
                {commands.map((command) => (
                  <tr key={command.id}>
                    <td>{command.entityId}</td>
                    <td className={command.status === "confirmed" ? "ok" : ""}>{command.status}</td>
                    <td>{command.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
