import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.js";
import { createContext, startRuleScheduler } from "./context.js";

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

if (socketPath) {
  rmSync(socketPath, { force: true });
  await app.listen({ path: socketPath });
  console.log(`HomePivot API 已监听 Unix Socket：${socketPath}`);
  context.logger.info("boot", "API 已监听 Unix Socket", { socketPath });
} else {
  const port = Number(process.env.PORT ?? 8787);
  await app.listen({ host: "0.0.0.0", port });
  console.log(`HomePivot API 已监听 http://0.0.0.0:${port}`);
  context.logger.info("boot", "API 已监听 TCP 端口", { port });
}
