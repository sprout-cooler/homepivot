import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useLive } from "../live-context";
import type { CommandTicket, Entity } from "../../../../packages/shared/src/index";

interface Health { status: string; mode: string; gatewayPrefix: string | null }

const POLL_INTERVAL = 30000;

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
          <strong>实时通道</strong>
          <p>{status === "open" ? "已连接，状态变化自动刷新" : "未连接，改为定时刷新"}</p>
          <p className="muted">定时刷新间隔 {POLL_INTERVAL / 1000} 秒</p>
        </div>
      </div>
      <div className="card">
        <strong>命令记录</strong>
        {commands.length === 0 ? <p className="muted">暂无命令记录</p> : (
          <table>
            <thead>
              <tr><th>时间</th><th>设备</th><th>动作</th><th>状态</th><th>详情</th><th>操作人</th></tr>
            </thead>
            <tbody>
              {commands.map((command) => (
                <tr key={command.id}>
                  <td>{command.createdAt}</td>
                  <td>{command.entityId}</td>
                  <td>{command.action}</td>
                  <td className={command.status === "confirmed" ? "ok" : command.status === "rejected" || command.status === "failed" ? "error" : ""}>
                    {command.status}
                  </td>
                  <td>{command.detail}</td>
                  <td>{command.requestedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
