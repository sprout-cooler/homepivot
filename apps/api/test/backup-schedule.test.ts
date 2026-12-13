import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";
import { validateBackupDirectory } from "../src/backup-files";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000"
};

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-backup-"));
  dirs.push(dataDir);
  const context = createContext({ dataDir, gatewayMode: true, gatewayPrefix: "/app/homepivot", socketPath: "" });
  const app = await buildApp(context);
  instances.push({ context, app });
  return { context, app, dataDir };
}

afterEach(async () => {
  while (instances.length > 0) {
    const instance = instances.pop() as (typeof instances)[number];
    await instance.app.close();
    instance.context.ha.stopWebSocket();
    instance.context.store.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop() as string, { recursive: true, force: true });
  }
});

describe("备份目录校验", () => {
  it("拒绝相对路径、临时目录、越界路径、根目录与文件路径", async () => {
    const { dataDir } = await setup();
    expect(() => validateBackupDirectory("relative/dir", dataDir)).toThrow("绝对路径");
    expect(() => validateBackupDirectory("/tmp/homepivot", dataDir)).toThrow("临时或系统目录");
    expect(() => validateBackupDirectory("/proc/backups", dataDir)).toThrow("临时或系统目录");
    const traversal = `${dataDir}${process.platform === "win32" ? "\\..\\escape" : "/../escape"}`;
    expect(() => validateBackupDirectory(traversal, dataDir)).toThrow("越界");
    expect(() => validateBackupDirectory("/", dataDir)).toThrow("根目录");
    const filePath = join(dataDir, "not-a-dir");
    writeFileSync(filePath, "x");
    expect(() => validateBackupDirectory(filePath, dataDir)).toThrow("不是目录");
  });

  it("合法目录自动创建并通过可写探针，探针不残留", async () => {
    const { dataDir } = await setup();
    const custom = join(dataDir, "custom-backups");
    const resolved = validateBackupDirectory(custom, dataDir);
    expect(resolved).toBe(custom);
    expect(existsSync(custom)).toBe(true);
    expect(readdirSync(custom).filter((name) => name.startsWith(".homepivot-write-probe"))).toEqual([]);
  });

  it("配置错误时接口报错并保留原配置", async () => {
    const { app, dataDir } = await setup();
    const custom = join(dataDir, "safe-backups");
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/backups/settings",
      headers: adminHeaders,
      payload: { schedule: "daily", retention: 5, directory: custom }
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings).toMatchObject({ schedule: "daily", retention: 5, directory: custom });

    const invalid = await app.inject({
      method: "PUT",
      url: "/api/v1/backups/settings",
      headers: adminHeaders,
      payload: { schedule: "weekly", retention: 2, directory: "/tmp/homepivot" }
    });
    expect(invalid.statusCode).toBe(400);
    const overview = await app.inject({ method: "GET", url: "/api/v1/backups", headers: adminHeaders });
    expect(overview.json().settings).toMatchObject({ schedule: "daily", retention: 5, directory: custom });
  });

  it("周期与保留份数参数校验", async () => {
    const { app } = await setup();
    for (const payload of [
      { schedule: "hourly", retention: 3 },
      { schedule: "interval", intervalHours: 0, retention: 3 },
      { schedule: "daily", retention: 0 },
      { schedule: "daily", retention: 99 }
    ]) {
      const response = await app.inject({ method: "PUT", url: "/api/v1/backups/settings", headers: adminHeaders, payload });
      expect(response.statusCode).toBe(400);
    }
  });
});

describe("手动备份、列表、保留份数与删除", () => {
  it("立即备份生成可读文件并出现在列表，删除后消失，操作写审计", async () => {
    const { app, context } = await setup();
    const created = await app.inject({ method: "POST", url: "/api/v1/backups", headers: adminHeaders });
    expect(created.statusCode).toBe(200);
    const file = created.json();
    expect(file).toMatchObject({ kind: "manual" });
    expect(file.size).toBeGreaterThan(0);
    expect(file.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(existsSync(file.path)).toBe(true);

    const overview = await app.inject({ method: "GET", url: "/api/v1/backups", headers: adminHeaders });
    expect(overview.json().items).toHaveLength(1);
    expect(overview.json().items[0].name).toBe(file.name);
    expect(overview.json().directory).toBe(join(context.options.dataDir, "backups"));

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    expect(audit.json().some((event: { action: string; target: string }) => event.action === "backup" && event.target === "manual")).toBe(true);

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/backups/${encodeURIComponent(file.name)}`,
      headers: adminHeaders
    });
    expect(deleted.statusCode).toBe(200);
    expect(existsSync(file.path)).toBe(false);
    expect((await app.inject({ method: "GET", url: "/api/v1/backups", headers: adminHeaders })).json().items).toHaveLength(0);
    expect((await app.inject({
      method: "DELETE",
      url: `/api/v1/backups/${encodeURIComponent(file.name)}`,
      headers: adminHeaders
    })).statusCode).toBe(404);
  });

  it("超出保留份数的旧备份按时间清理", async () => {
    const { app, context } = await setup();
    await app.inject({
      method: "PUT",
      url: "/api/v1/backups/settings",
      headers: adminHeaders,
      payload: { schedule: "off", retention: 2 }
    });
    const first = context.createBackup("manual", "admin");
    const second = context.createBackup("manual", "admin");
    const third = context.createBackup("manual", "admin");
    const overview = context.backupOverview();
    expect(overview.items).toHaveLength(2);
    expect(existsSync(first.path)).toBe(false);
    expect(existsSync(second.path)).toBe(true);
    expect(existsSync(third.path)).toBe(true);
  });

  it("拒绝非法文件名与路径穿越", async () => {
    const { app } = await setup();
    for (const name of ["..%2Fescape.json", "not-a-backup.json", "homepivot-backup-v1-20260101T000000000Z-manual.json"]) {
      const response = await app.inject({ method: "POST", url: `/api/v1/backups/${name}/restore`, headers: adminHeaders, payload: { confirm: "restore" } });
      expect([400, 404]).toContain(response.statusCode);
    }
  });
});

describe("周期调度", () => {
  it("自定义间隔到期后生成自动备份并更新时间，未到期不重复执行", async () => {
    const { context } = await setup();
    context.saveBackupSettings({ schedule: "interval", intervalHours: 6, retention: 5 }, "admin");
    const now = new Date("2026-12-14T10:00:00.000Z");
    context.store.setSetting("backup", {
      ...context.backupConfig(),
      lastRunAt: new Date(now.getTime() - 7 * 3600 * 1000).toISOString()
    });

    const created = context.runDueBackup(now);
    expect(created).toMatchObject({ kind: "auto" });
    const config = context.backupConfig();
    expect(config.lastRunAt).toBe(now.toISOString());
    expect(context.backupOverview().nextRunAt).toBe(new Date(now.getTime() + 6 * 3600 * 1000).toISOString());
    expect(context.runDueBackup(now)).toBeNull();
  });

  it("每天 / 每周 / 关闭与首次启用行为正确", async () => {
    const { context } = await setup();
    const now = new Date("2026-12-14T10:00:00.000Z");

    context.saveBackupSettings({ schedule: "daily", retention: 3 }, "admin");
    expect(context.backupConfig().lastRunAt).toBeTruthy();
    expect(context.runDueBackup(now)).toBeNull();
    context.store.setSetting("backup", {
      ...context.backupConfig(),
      lastRunAt: new Date(now.getTime() - 25 * 3600 * 1000).toISOString()
    });
    expect(context.runDueBackup(now)).toMatchObject({ kind: "auto" });

    context.saveBackupSettings({ schedule: "weekly", retention: 3 }, "admin");
    context.store.setSetting("backup", {
      ...context.backupConfig(),
      lastRunAt: new Date(now.getTime() - 6 * 24 * 3600 * 1000).toISOString()
    });
    expect(context.runDueBackup(now)).toBeNull();
    context.store.setSetting("backup", {
      ...context.backupConfig(),
      lastRunAt: new Date(now.getTime() - 8 * 24 * 3600 * 1000).toISOString()
    });
    expect(context.runDueBackup(now)).toMatchObject({ kind: "auto" });

    context.saveBackupSettings({ schedule: "off", retention: 3 }, "admin");
    expect(context.runDueBackup(now)).toBeNull();
    expect(context.backupOverview().nextRunAt).toBeNull();
  });

  it("自动备份同样受保留份数约束", async () => {
    const { context } = await setup();
    context.saveBackupSettings({ schedule: "interval", intervalHours: 1, retention: 2 }, "admin");
    const base = new Date("2026-12-14T10:00:00.000Z").getTime();
    for (let index = 0; index < 4; index += 1) {
      const now = new Date(base + index * 2 * 3600 * 1000);
      context.store.setSetting("backup", {
        ...context.backupConfig(),
        lastRunAt: new Date(now.getTime() - 2 * 3600 * 1000).toISOString()
      });
      expect(context.runDueBackup(now)).toMatchObject({ kind: "auto" });
    }
    expect(context.backupOverview().items).toHaveLength(2);
  });
});

describe("从备份恢复", () => {
  it("需要二次确认，恢复后覆盖当前账号、户型与规则并写审计", async () => {
    const { app, context } = await setup();
    const rule = (await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "备份中的规则",
        conditions: [{ entityId: "light.living", operator: "eq", value: "on" }],
        action: { entityId: "light.living", service: "light.turn_on", params: {} },
        mode: "auto"
      }
    })).json();
    const backup = (await app.inject({ method: "POST", url: "/api/v1/backups", headers: adminHeaders })).json();

    await app.inject({ method: "DELETE", url: `/api/v1/rules/${rule.id}`, headers: adminHeaders });
    expect((context.store.db.prepare("SELECT COUNT(*) AS count FROM rules").get() as { count: number }).count).toBe(0);

    const withoutConfirm = await app.inject({
      method: "POST",
      url: `/api/v1/backups/${encodeURIComponent(backup.name)}/restore`,
      headers: adminHeaders,
      payload: {}
    });
    expect(withoutConfirm.statusCode).toBe(400);
    expect((context.store.db.prepare("SELECT COUNT(*) AS count FROM rules").get() as { count: number }).count).toBe(0);

    const restored = await app.inject({
      method: "POST",
      url: `/api/v1/backups/${encodeURIComponent(backup.name)}/restore`,
      headers: adminHeaders,
      payload: { confirm: "restore" }
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().imported.rules).toBe(1);
    const rows = context.store.db.prepare("SELECT name FROM rules").all() as Array<{ name: string }>;
    expect(rows.map((row) => row.name)).toEqual(["备份中的规则"]);

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    const restoreAudit = audit.json().filter((event: { action: string; target: string }) => event.action === "backup" && event.target === "restore");
    expect(restoreAudit).toHaveLength(1);
    expect(restoreAudit[0].detail).toContain(backup.name);
  });

  it("自定义目录中的备份也能恢复，成员无权操作", async () => {
    const { app, dataDir } = await setup();
    const custom = join(dataDir, "shared-backups");
    await app.inject({
      method: "PUT",
      url: "/api/v1/backups/settings",
      headers: adminHeaders,
      payload: { schedule: "off", retention: 3, directory: custom }
    });
    const backup = (await app.inject({ method: "POST", url: "/api/v1/backups", headers: adminHeaders })).json();
    expect(backup.path.startsWith(custom)).toBe(true);

    const memberHeaders = { "x-trim-username": "member", "x-trim-isadmin": "false" };
    expect((await app.inject({ method: "GET", url: "/api/v1/backups", headers: memberHeaders })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/v1/backups", headers: memberHeaders })).statusCode).toBe(403);
    expect((await app.inject({
      method: "POST",
      url: `/api/v1/backups/${encodeURIComponent(backup.name)}/restore`,
      headers: memberHeaders,
      payload: { confirm: "restore" }
    })).statusCode).toBe(403);
  });
});
