import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SCHEMA_VERSION, Store } from "@homepivot/storage";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

type Instance = {
  context: ReturnType<typeof createContext>;
  app: Awaited<ReturnType<typeof buildApp>>;
  dataDir: string;
};

const dirs: string[] = [];
const instances: Instance[] = [];

async function setup(existingDataDir?: string): Promise<Instance> {
  const dataDir = existingDataDir ?? mkdtempSync(join(tmpdir(), "homepivot-backup-"));
  if (!existingDataDir) {
    dirs.push(dataDir);
  }
  const context = createContext({ dataDir, gatewayMode: true, gatewayPrefix: "/app/homepivot", socketPath: "" });
  const app = await buildApp(context);
  const instance: Instance = { context, app, dataDir };
  instances.push(instance);
  return instance;
}

afterEach(async () => {
  while (instances.length > 0) {
    const instance = instances.pop() as Instance;
    await instance.app.close();
    instance.context.store.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop() as string, { recursive: true, force: true });
  }
});

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000"
};

const memberHeaders = {
  "x-trim-username": "viewer",
  "x-trim-isadmin": "false"
};

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==",
  "base64"
);

describe("数据库版本化迁移", () => {
  it("新库执行全部迁移并记录 schema 版本", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "homepivot-migrate-"));
    dirs.push(dataDir);
    const store = new Store(dataDir);
    expect(store.schemaVersion).toBe(SCHEMA_VERSION);
    expect(store.appliedMigrations.map((item) => item.version)).toEqual([1, 2, 3, 4, 5, 6]);
    store.close();
  });

  it("旧库升级时补登记基线并增量加列，不丢已有数据", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "homepivot-legacy-"));
    dirs.push(dataDir);
    const legacy = new DatabaseSync(join(dataDir, "homepivot.db"));
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    legacy.prepare("INSERT INTO users(id, username, password_hash, role, created_at) VALUES(?, ?, ?, ?, ?)")
      .run("u1", "legacy", "salt:hash", "admin", new Date().toISOString());
    legacy.close();

    const store = new Store(dataDir);
    expect(store.schemaVersion).toBe(SCHEMA_VERSION);
    expect(store.appliedMigrations.map((item) => item.version)).toEqual([1, 2, 3, 4, 5, 6]);
    const columns = store.db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
    expect(columns.some((column) => column.name === "disabled")).toBe(true);
    const row = store.db.prepare("SELECT username, disabled FROM users WHERE id = 'u1'").get() as { username: string; disabled: number };
    expect(row.username).toBe("legacy");
    expect(Number(row.disabled)).toBe(0);
    store.close();
  });
});

describe("配置、账号与户型备份迁移", () => {
  it("导出后可在全新数据目录恢复设置、账号、户型、底图与规则", async () => {
    const first = await setup();
    await first.app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: { type: "image/png", data: PNG.toString("base64") }
    });
    const savedLayout = await first.app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: {
        id: "main",
        name: "默认户型",
        imageOpacity: 0.5,
        imageX: 12,
        imageY: 24,
        imageScale: 1.2,
        width: 1000,
        height: 700,
        rooms: [{ id: "room-1", name: "客厅", x: 20, y: 30, width: 400, height: 300 }],
        devices: [{ entityId: "light.living", x: 200, y: 150 }],
        calibration: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, lengthM: 5 }
      }
    });
    expect(savedLayout.statusCode).toBe(200);

    const createdUser = await first.app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: adminHeaders,
      payload: { username: "bob", password: "member123", role: "member" }
    });
    expect(createdUser.statusCode).toBe(200);

    await first.app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      headers: adminHeaders,
      payload: { allowedTargets: ["light.living"] }
    });
    await first.app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "客厅灯规则",
        condition: { entityId: "light.living", operator: "eq", value: "on" },
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });

    const exported = await first.app.inject({ method: "GET", url: "/api/v1/backup", headers: adminHeaders });
    expect(exported.statusCode).toBe(200);
    const bundle = exported.json();
    expect(bundle.format).toBe("homepivot-backup");
    expect(bundle.schemaVersion).toBe(SCHEMA_VERSION);
    expect(bundle.data.users.map((user: { username: string }) => user.username)).toContain("bob");
    expect(bundle.data.users.every((user: { id: string }) => !user.id.startsWith("gateway:"))).toBe(true);
    expect(bundle.data.layoutImage.contentType).toBe("image/png");
    expect(bundle.data.rules).toHaveLength(1);

    const second = await setup();
    const imported = await second.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: bundle
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().imported).toMatchObject({ users: 1, layouts: 1, rules: 1, image: true });

    const layout = await second.app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    const restored = layout.json();
    expect(restored.image).toBeTruthy();
    expect(restored.imageX).toBe(12);
    expect(restored.calibration.metersPerPixel).toBeCloseTo(0.05, 6);
    expect(restored.rooms[0].name).toBe("客厅");

    const image = await second.app.inject({ method: "GET", url: "/api/v1/layout/image", headers: adminHeaders });
    expect(image.statusCode).toBe(200);
    expect(image.rawPayload.equals(PNG)).toBe(true);

    const users = await second.app.inject({ method: "GET", url: "/api/v1/users", headers: adminHeaders });
    expect(users.json().some((user: { username: string }) => user.username === "bob")).toBe(true);

    const settings = await second.app.inject({ method: "GET", url: "/api/v1/settings/ha", headers: adminHeaders });
    expect(settings.json().allowedTargets).toEqual(["light.living"]);

    const rules = await second.app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders });
    expect(rules.json()).toHaveLength(1);
    expect(rules.json()[0].name).toBe("客厅灯规则");
  });

  it("备份带布局能力门禁，并完整保留自由形状房间", async () => {
    const first = await setup();
    const saved = await first.app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: {
        id: "main",
        name: "自由形状",
        width: 1000,
        height: 700,
        rooms: [{
          id: "room-l",
          name: "L 形客厅",
          x: 999,
          y: 999,
          width: 1,
          height: 1,
          points: [
            { x: 100, y: 100 },
            { x: 400, y: 100 },
            { x: 400, y: 200 },
            { x: 250, y: 200 },
            { x: 250, y: 400 },
            { x: 100, y: 400 }
          ]
        }],
        devices: []
      }
    });
    expect(saved.statusCode).toBe(200);

    const bundle = (await first.app.inject({ method: "GET", url: "/api/v1/backup", headers: adminHeaders })).json();
    expect(bundle.schemaVersion).toBe(SCHEMA_VERSION);
    expect(bundle.features).toContain("polygon-rooms");
    expect(bundle.data.layouts[0].rooms[0].points).toHaveLength(6);

    const rejected = await first.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: { ...bundle, features: ["future-room-geometry"] }
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.code).toBe("BACKUP_FEATURE_UNSUPPORTED");

    const second = await setup();
    const imported = await second.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: bundle
    });
    expect(imported.statusCode).toBe(200);

    const restored = (await second.app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders })).json();
    expect(restored.rooms[0].points).toHaveLength(6);
    expect(restored.rooms[0]).toMatchObject({ x: 100, y: 100, width: 300, height: 300 });
  });

  it("拒绝高于当前 schema 的备份，成员不能导出或导入", async () => {
    const { app } = await setup();
    const bundle = (await app.inject({ method: "GET", url: "/api/v1/backup", headers: adminHeaders })).json();

    const rejected = await app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: { ...bundle, schemaVersion: SCHEMA_VERSION + 1 }
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.code).toBe("BACKUP_VERSION_UNSUPPORTED");

    const memberExport = await app.inject({ method: "GET", url: "/api/v1/backup", headers: memberHeaders });
    expect(memberExport.statusCode).toBe(403);
    const memberImport = await app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: memberHeaders,
      payload: bundle
    });
    expect(memberImport.statusCode).toBe(403);
  });

  it("导出导入多条件、时间触发规则与位置设置", async () => {
    const first = await setup();
    await first.app.inject({
      method: "PUT",
      url: "/api/v1/settings/location",
      headers: adminHeaders,
      payload: { latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" }
    });
    await first.app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "日出后关灯",
        triggerType: "time",
        timeTrigger: { kind: "sun", at: "sunrise", offsetMinutes: 30 },
        conditions: [
          { entityId: "light.living", operator: "eq", value: "on" },
          { entityId: "fan.bedroom", operator: "eq", value: "on" }
        ],
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });

    const bundle = (await first.app.inject({ method: "GET", url: "/api/v1/backup", headers: adminHeaders })).json();
    expect(bundle.schemaVersion).toBe(SCHEMA_VERSION);
    expect(bundle.features).toContain("rule-multi-condition");
    expect(bundle.features).toContain("rule-time-trigger");
    expect(bundle.data.location).toMatchObject({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" });
    expect(bundle.data.rules[0].conditions).toHaveLength(2);
    expect(bundle.data.rules[0].timeTrigger).toMatchObject({ kind: "sun", at: "sunrise", offsetMinutes: 30 });

    const second = await setup();
    const imported = await second.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: bundle
    });
    expect(imported.statusCode).toBe(200);

    const rules = (await second.app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders })).json();
    expect(rules[0].conditions).toHaveLength(2);
    expect(rules[0].triggerType).toBe("time");
    const location = (await second.app.inject({ method: "GET", url: "/api/v1/settings/location", headers: adminHeaders })).json();
    expect(location).toMatchObject({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai", configured: true });
  });

  it("旧版 schema 3 单条件规则备份仍可导入并按旧行为运行", async () => {
    const first = await setup();
    const bundle = (await first.app.inject({ method: "GET", url: "/api/v1/backup", headers: adminHeaders })).json();
    const legacy = {
      ...bundle,
      schemaVersion: 3,
      features: ["polygon-rooms", "openings"],
      data: {
        ...bundle.data,
        location: undefined,
        rules: [{
          id: "legacy-rule",
          name: "旧规则",
          condition: { entityId: "light.living", operator: "eq", value: "on" },
          action: { entityId: "light.living", service: "light.turn_off", params: {} },
          mode: "suggest",
          enabled: true,
          grantedBy: null,
          createdAt: new Date().toISOString()
        }]
      }
    };
    const second = await setup();
    const imported = await second.app.inject({
      method: "POST",
      url: "/api/v1/backup/import",
      headers: adminHeaders,
      payload: legacy
    });
    expect(imported.statusCode).toBe(200);

    const rules = (await second.app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders })).json();
    expect(rules[0].condition.entityId).toBe("light.living");
    expect(rules[0].conditions).toHaveLength(1);
    expect(rules[0].triggerType).toBe("state");
  });
});
