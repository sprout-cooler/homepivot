import { useEffect, useState } from "react";
import { api, ApiError } from "../api";

interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

export function AuditPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<AuditEvent[]>("/audit").then(setEvents).catch((err) => {
      setError(err instanceof ApiError && err.status === 403 ? "仅管理员可查看审计" : "读取失败");
    });
  }, []);

  return (
    <div>
      <h1>审计</h1>
      {error && <p className="error">{error}</p>}
      <div className="card">
        <table>
          <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>目标</th><th>详情</th></tr></thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>{event.createdAt}</td>
                <td>{event.actor}</td>
                <td>{event.action}</td>
                <td>{event.target}</td>
                <td>{event.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
