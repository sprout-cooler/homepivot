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
import type { CommandTicket, Entity } from "../../../../packages/shared/src/index";

interface Health { status: string; mode: string; gatewayPrefix: string | null }

const POLL_INTERVAL = 30000;

const statusLabels: Record<string, string> = {
  accepted: "已受理",
  confirmed: "已确认",
  rejected: "已拒绝",
  failed: "执行失败",
  unconfirmed: "未确认"
};

const statusTones: Record<string, Tone> = {
  accepted: "accent",
  confirmed: "ok",
  rejected: "danger",
  failed: "danger",
  unconfirmed: "warn"
};

export function DashboardPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [entityCount, setEntityCount] = useState(0);
  const [commands, setCommands] = useState<CommandTicket[]>([]);
  const { client, status } = useLive();

  const load = useCallback(async () => {
    try {
      const [h, e, c] = await Promise.all([
        api<Health>("/health"),
        api<Entity[]>("/entities"),
        api<CommandTicket[]>("/commands")
      ]);
      setHealth(h);
      setEntityCount(e.length);
      setCommands(c);
    } catch {
      // 概览页允许暂时读不到，保持上一次渲染结果。
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.onEvent((event) => {
      if (event.type === "command") {
        const ticket = event.ticket as CommandTicket | undefined;
        if (ticket) {
          setCommands((current) => [ticket, ...current.filter((item) => item.id !== ticket.id)].slice(0, 100));
        }
        return;
      }
      if (event.type === "resync") {
        void load();
      }
    });
  }, [client, load]);

  useEffect(() => {
    if (status === "open") {
      return;
    }
    const timer = window.setInterval(() => {
      void load();
    }, POLL_INTERVAL);
    return () => window.clearInterval(timer);
  }, [status, load]);

  const serviceOk = health?.status === "ok";
  const serviceTone = health ? (serviceOk ? "ok" : "warn") : "idle";

  return (
    <div className="stack">
      <PageHeader
        eyebrow="控制台"
        title="概览"
        subtitle="实时掌握全屋设备、服务与命令流转。"
        actions={
          <>
            <LiveBadge />
            <button className="btn ghost small" onClick={() => void load()}>
              <Icon name="refresh" size={15} />
              刷新
            </button>
          </>
        }
      />

      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">系统状态</p>
          <div className="hero-status">
            <span className={`status-orb ${serviceTone}`} aria-hidden="true" />
            <div>
              <h2>{health ? (serviceOk ? "服务运行正常" : `服务状态 · ${health.status}`) : "正在读取服务状态"}</h2>
              <p>
                {health
                  ? `${health.mode === "live" ? "真实 Home Assistant" : "模拟 Home Assistant"} · 网关前缀 ${
                      health.gatewayPrefix ?? "根路径"
                    }`
                  : "等待服务端返回健康检查结果"}
              </p>
            </div>
          </div>
        </div>
        <dl className="hero-metrics">
          <div>
            <dt>设备实体</dt>
            <dd>{entityCount}</dd>
          </div>
          <div>
            <dt>实时通道</dt>
            <dd className={status === "open" ? "text-ok" : ""}>{status === "open" ? "已连接" : "未连接"}</dd>
          </div>
          <div>
            <dt>刷新策略</dt>
            <dd>{status === "open" ? "事件驱动" : `${POLL_INTERVAL / 1000} 秒轮询`}</dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>命令记录</h2>
            <p>最近下发的控制指令与确认结果</p>
          </div>
          <span className="count-pill">{commands.length}</span>
        </div>
        {commands.length === 0 ? (
          <EmptyState
            icon="bolt"
            title="暂无命令记录"
            hint="从「设备」页发起控制后，这里会实时出现指令流转记录。"
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>设备</th>
                  <th>动作</th>
                  <th>状态</th>
                  <th>详情</th>
                  <th>操作人</th>
                </tr>
              </thead>
              <tbody>
                {commands.map((command) => (
                  <tr key={command.id}>
                    <td className="mono">{formatTime(command.createdAt)}</td>
                    <td>
                      <strong>{command.entityId}</strong>
                    </td>
                    <td>
                      <code>{command.action}</code>
                    </td>
                    <td>
                      <StatusChip tone={statusTones[command.status] ?? "muted"}>
                        {statusLabels[command.status] ?? command.status}
                      </StatusChip>
                    </td>
                    <td className="cell-detail">{command.detail}</td>
                    <td>
                      <span className="chip chip-muted">{command.requestedBy}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
