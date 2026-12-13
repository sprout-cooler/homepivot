import type { AppContext, HaConnectionReport } from "./context.js";
import { redactValue, type LogEntry, type StructuredLogger } from "./logger.js";
import { APP_VERSION } from "./version.js";

/**
 * 诊断包：管理员排障时一键导出。
 *
 * 只包含运行版本、镜像标签、数据库迁移台账、HA 连接报告、最近错误摘要与计数，
 * 不包含令牌、API Key、密码摘要或任何设备明文内容；导出前再做一次深度脱敏兜底。
 */
export interface DiagnosticsReport {
  format: "homepivot-diagnostics";
  generatedAt: string;
  app: {
    version: string;
    imageTag: string | null;
    mode: "live" | "mock";
    gatewayPrefix: string | null;
    node: string;
    platform: string;
    uptimeSeconds: number;
  };
  database: {
    schemaVersion: number;
    migrations: Array<{ version: number; name: string; appliedAt: string }>;
  };
  ha: HaConnectionReport;
  config: {
    allowedTargets: number;
    aiConfigured: boolean;
    locationConfigured: boolean;
  };
  counts: {
    entities: number;
    commands: number;
    rules: number;
    audits: number;
  };
  errors: LogEntry[];
  logs: { file: string; size: number; files: string[] };
}

function count(context: AppContext, table: string): number {
  const row = context.store.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return Number(row.count ?? 0);
}

export function buildDiagnostics(context: AppContext, logger: StructuredLogger): DiagnosticsReport {
  const settings = context.settings();
  const ai = context.aiSettings();
  const locationStored = context.store.db.prepare("SELECT value FROM settings WHERE key = 'location'").get();
  const report: DiagnosticsReport = {
    format: "homepivot-diagnostics",
    generatedAt: new Date().toISOString(),
    app: {
      version: APP_VERSION,
      imageTag: process.env.HOMEPIVOT_IMAGE_TAG ?? null,
      mode: settings.mode,
      gatewayPrefix: context.options.gatewayPrefix || null,
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      uptimeSeconds: Math.round(process.uptime())
    },
    database: {
      schemaVersion: context.store.schemaVersion,
      migrations: context.store.appliedMigrations
    },
    ha: context.connectionReport(),
    config: {
      allowedTargets: settings.allowedTargets.length,
      aiConfigured: Boolean(ai.baseUrl && ai.model),
      locationConfigured: Boolean(locationStored)
    },
    counts: {
      entities: count(context, "entities"),
      commands: count(context, "commands"),
      rules: count(context, "rules"),
      audits: count(context, "audit")
    },
    errors: logger.recentErrors(20),
    logs: logger.snapshot()
  };
  return redactValue(report) as DiagnosticsReport;
}
