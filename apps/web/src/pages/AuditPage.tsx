import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { EmptyState, PageHeader, StatusChip, formatTime, type Tone } from "../components/ui";

interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

function actionTone(action: string): Tone {
  const value = action.toLowerCase();
  if (value.includes("fail") || value.includes("error") || value.includes("deny") || value.includes("reject")) {
    return "danger";
  }
  if (value.includes("login") || value.includes("logout")) {
    return "accent";
  }
  if (value.includes("rule") || value.includes("grant")) {
    return "warn";
  }
  return "muted";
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
    <div className="stack">
      <PageHeader
        eyebrow="系统留痕"
        title="审计"
        subtitle="记录登录、控制、规则与配置变更，形成可追溯的全链路日志。"
        actions={<span className="count-pill">{events.length} 条事件</span>}
      />
      {error && <p className="notice error">{error}</p>}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>事件时间线</h2>
            <p>按时间倒序展示最近的系统操作</p>
          </div>
        </div>
        {events.length === 0 ? (
          <EmptyState
            icon="audit"
            title={error ? "暂无可展示的审计事件" : "还没有审计事件"}
            hint={error ? "当前账户没有访问审计日志的权限。" : "登录、设备控制与规则变更都会在这里留下记录。"}
          />
        ) : (
          <ol className="timeline roomy">
            {events.map((event) => {
              const tone = actionTone(event.action);
              return (
                <li className="timeline-item" key={event.id}>
                  <span className={`timeline-dot tone-${tone}`} aria-hidden="true" />
                  <div className="timeline-body">
                    <div className="timeline-head">
                      <strong>{event.action}</strong>
                      <StatusChip tone={tone}>{event.actor}</StatusChip>
                      <time className="muted small">{formatTime(event.createdAt)}</time>
                    </div>
                    <p>
                      <span className="mono">{event.target}</span> · {event.detail}
                    </p>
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
