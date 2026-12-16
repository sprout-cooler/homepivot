import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.js";
import { createContext, startRuleScheduler } from "./context.js";
import { startSocketBridge } from "./socket-bridge.js";

const dataDir = process.env.HOMEPIVOT_DATA_DIR ?? resolve(process.cwd(), "data");
const gatewayPrefix = process.env.HOMEPIVOT_GATEWAY_PREFIX ?? "";
const socketPath = process.env.SOCKET_PATH ?? "";
const gatewayMode = Boolean(gatewayPrefix || socketPath || process.env.HOMEPIVOT_GATEWAY_MODE === "true");

const context = createContext({ dataDir, gatewayPrefix, socketPath, gatewayMode });
startRuleScheduler(context);
// 备份调度在服务端运行，不依赖前端在线；每分钟检查一次是否到期。
const runBackupCheck = (): void => {
  try {
    context.runDueBackup();
  } catch (error) {
    context.logger.error("backup", error instanceof Error ? error.message : String(error));
  }
};
const backupTimer = setInterval(runBackupCheck, 60_000);
backupTimer.unref();
setTimeout(runBackupCheck, 5_000).unref();
const app = await buildApp(context);
context.logger.info("boot", "HomePivot 服务启动", { dataDir, gatewayPrefix: gatewayPrefix || null });

const port = Number(process.env.PORT ?? 8787);

if (socketPath) {
  rmSync(socketPath, { force: true });
  await app.listen({ path: socketPath });
  console.log(`HomePivot API 已监听 Unix Socket：${socketPath}`);
  context.logger.info("boot", "API 已监听 Unix Socket", { socketPath });

  // fnOS 网关只走 Unix Socket。bridge 网络下再用端口映射暴露同一个服务：
  // 8787 只做 TCP→Socket 转发，供 compose 健康检查与本机排障，不改变网关链路。
  const bridge = await startSocketBridge(socketPath, port);
  console.log(`HomePivot API 端口映射已就绪：0.0.0.0:${bridge.port} -> ${socketPath}`);
  context.logger.info("boot", "API 端口已转发到 Unix Socket", { port: bridge.port, socketPath });
} else {
  await app.listen({ host: "0.0.0.0", port });
  console.log(`HomePivot API 已监听 http://0.0.0.0:${port}`);
  context.logger.info("boot", "API 已监听 TCP 端口", { port });
}

// live 模式启动后补一次全量同步：升级 / 重启后不用手动点自检也能拿到区域与 HA 版本。
// 延迟执行，避免与实时通道的首次握手抢连接。
if (context.settings().mode === "live") {
  setTimeout(() => {
    void context.syncEntities().catch((error) => {
      context.recordHaError("startup-sync", error);
    });
  }, 3_000).unref();
}
