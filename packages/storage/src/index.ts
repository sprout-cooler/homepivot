import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");

/** 当前数据库 schema 版本。每次新增迁移时 +1，并同步导出到备份文件。 */
export const SCHEMA_VERSION = 6;

interface Migration {
  version: number;
  name: string;
  up: (db: InstanceType<typeof DatabaseSync>) => void;
}

function tableExists(db: InstanceType<typeof DatabaseSync>, name: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as { name: string } | undefined;
  return Boolean(row);
}

function columnExists(db: InstanceType<typeof DatabaseSync>, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((item) => item.name === column);
}

/**
 * 迁移按版本号单调递增执行，执行记录写入 schema_migrations。
 * 0.2.3 及更早版本没有迁移台账，首次升级时先把既有库登记为 v1 基线，
 * 再从 v2 开始补齐增量，避免重复建表或重复加列。
 */
const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial-schema",
    up: (db) => {
      db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        disabled INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS entities (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        name TEXT NOT NULL,
        area TEXT,
        state TEXT NOT NULL,
        attributes TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS facts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_id TEXT NOT NULL,
        state TEXT NOT NULL,
        attributes TEXT NOT NULL,
        source TEXT NOT NULL,
        observed_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS commands (
        id TEXT PRIMARY KEY,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        params TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS layouts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        condition TEXT NOT NULL,
        action TEXT NOT NULL,
        mode TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        granted_by TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rule_runs (
        id TEXT PRIMARY KEY,
        rule_id TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      `);
    }
  },
  {
    version: 2,
    name: "account-disabled-and-query-indexes",
    up: (db) => {
      // 更早版本的 users 表没有 disabled 列，CREATE TABLE IF NOT EXISTS 不会补列。
      if (!columnExists(db, "users", "disabled")) {
        db.exec("ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;");
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_facts_entity ON facts(entity_id, observed_at);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit(created_at);
        CREATE INDEX IF NOT EXISTS idx_commands_created ON commands(created_at);
      `);
    }
  },
  {
    version: 3,
    name: "polygon-room-layouts",
    up: () => {
      // 布局几何保存在 layouts.data JSON 中，无需改表。
      // 这里递增版本号，作为备份格式门禁：0.2.7 之前的版本会拒绝导入 schemaVersion=3 的备份，
      // 避免旧前端把自由形状房间按外接矩形显示。
    }
  },
  {
    version: 4,
    name: "rule-multi-condition-and-time-trigger",
    up: (db) => {
      // 旧库的 rules 只有 condition 单条件列；新列全部可空或有默认值，
      // 读取端在缺失时回退到 condition，保证旧规则行为不变。
      if (!columnExists(db, "rules", "conditions")) {
        db.exec("ALTER TABLE rules ADD COLUMN conditions TEXT;");
      }
      if (!columnExists(db, "rules", "condition_groups")) {
        db.exec("ALTER TABLE rules ADD COLUMN condition_groups TEXT;");
      }
      if (!columnExists(db, "rules", "trigger_type")) {
        db.exec("ALTER TABLE rules ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'state';");
      }
      if (!columnExists(db, "rules", "time_trigger")) {
        db.exec("ALTER TABLE rules ADD COLUMN time_trigger TEXT;");
      }
      if (!columnExists(db, "rule_runs", "trigger")) {
        db.exec("ALTER TABLE rule_runs ADD COLUMN trigger TEXT NOT NULL DEFAULT 'state';");
      }
      if (!columnExists(db, "rule_runs", "matched_conditions")) {
        db.exec("ALTER TABLE rule_runs ADD COLUMN matched_conditions TEXT;");
      }
      if (!columnExists(db, "rule_runs", "slot")) {
        db.exec("ALTER TABLE rule_runs ADD COLUMN slot TEXT;");
      }
      // 同一规则同一天同一时间槽只允许一条记录，防止调度器重启后重复触发。
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_rule_runs_slot
        ON rule_runs(rule_id, slot) WHERE slot IS NOT NULL;
      `);
    }
  },
  {
    version: 5,
    name: "layout-furniture",
    up: () => {
      // 家具保存在 layouts.data JSON 中，无需改表。
      // 递增版本号作为备份门禁：只认识 v4 的旧版本会拒绝导入带家具的备份，
      // 避免旧前端按「没有家具」渲染后保存丢数据。
    }
  },
  {
    version: 6,
    name: "scenes-and-notifications",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS scenes (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          actions TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS scene_runs (
          id TEXT PRIMARY KEY,
          scene_id TEXT NOT NULL,
          scene_name TEXT NOT NULL,
          status TEXT NOT NULL,
          detail TEXT NOT NULL,
          results TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_scene_runs_created ON scene_runs(created_at);
        CREATE TABLE IF NOT EXISTS notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          detail TEXT NOT NULL,
          entity_id TEXT,
          created_at TEXT NOT NULL,
          read_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
      `);
    }
  }
];

export class Store {
  readonly db: InstanceType<typeof DatabaseSync>;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, "homepivot.db"));
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const applied = new Set(
      (this.db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>)
        .map((row) => Number(row.version))
    );

    // 0.2.3 及更早版本没有台账：既有库的结构等价于 v1，直接登记基线。
    // v1 本身全部是 CREATE TABLE IF NOT EXISTS，顺带补齐历史库里可能缺失的表。
    if (applied.size === 0 && tableExists(this.db, "users")) {
      MIGRATIONS[0].up(this.db);
      this.db.prepare("INSERT INTO schema_migrations(version, name, applied_at) VALUES(1, 'legacy-baseline', ?)")
        .run(new Date().toISOString());
      applied.add(1);
    }

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) {
        continue;
      }
      this.db.exec("BEGIN IMMEDIATE");
      try {
        migration.up(this.db);
        this.db.prepare("INSERT INTO schema_migrations(version, name, applied_at) VALUES(?, ?, ?)")
          .run(migration.version, migration.name, new Date().toISOString());
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
  }

  get schemaVersion(): number {
    const row = this.db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as { version: number | null };
    return Number(row.version ?? 0);
  }

  get appliedMigrations(): Array<{ version: number; name: string; appliedAt: string }> {
    return (this.db.prepare("SELECT version, name, applied_at FROM schema_migrations ORDER BY version").all() as Array<Record<string, unknown>>)
      .map((row) => ({
        version: Number(row.version),
        name: String(row.name),
        appliedAt: String(row.applied_at)
      }));
  }

  /** 在单个事务中执行写入；任一步失败全部回滚。 */
  transaction<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : fallback;
  }

  setSetting(key: string, value: unknown): void {
    this.db.prepare(`
      INSERT INTO settings(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, JSON.stringify(value));
  }

  audit(actor: string, action: string, target: string, detail: string): void {
    this.db.prepare(`
      INSERT INTO audit(actor, action, target, detail, created_at) VALUES(?, ?, ?, ?, ?)
    `).run(actor, action, target, detail, new Date().toISOString());
  }

  close(): void {
    this.db.close();
  }
}
