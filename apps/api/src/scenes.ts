import { actionDescriptor } from "@homepivot/ha-client";
import type { CommandStatus, Scene, SceneAction, SceneRun, SceneRunStatus } from "@homepivot/shared";

const MAX_ACTIONS = 20;

export type SceneInputResult =
  | { ok: true; name: string; actions: SceneAction[] }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 场景输入校验。动作与规则动作共用结构，执行时同样走白名单与命令执行器，
 * 因此这里只做结构校验：名称、动作数量、实体存在性与动作是否受支持。
 */
export function normalizeSceneInput(input: unknown, entityExists: (entityId: string) => boolean): SceneInputResult {
  if (!isRecord(input)) {
    return { ok: false, error: "请求格式不正确" };
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) {
    return { ok: false, error: "场景名称不能为空" };
  }
  if (name.length > 60) {
    return { ok: false, error: "场景名称不能超过 60 个字符" };
  }
  if (!Array.isArray(input.actions) || input.actions.length === 0) {
    return { ok: false, error: "场景至少需要一个动作" };
  }
  if (input.actions.length > MAX_ACTIONS) {
    return { ok: false, error: `场景动作不能超过 ${MAX_ACTIONS} 个` };
  }
  const actions: SceneAction[] = [];
  for (const [index, raw] of input.actions.entries()) {
    if (!isRecord(raw)) {
      return { ok: false, error: `第 ${index + 1} 个动作格式不正确` };
    }
    const entityId = typeof raw.entityId === "string" ? raw.entityId.trim() : "";
    const service = typeof raw.service === "string" ? raw.service.trim() : "";
    if (!entityId) {
      return { ok: false, error: `第 ${index + 1} 个动作缺少实体` };
    }
    if (!entityExists(entityId)) {
      return { ok: false, error: `实体 ${entityId} 不存在，请先同步 HA 状态` };
    }
    if (!actionDescriptor(service)) {
      return { ok: false, error: `第 ${index + 1} 个动作不受支持：${service || "空"}` };
    }
    const params = isRecord(raw.params) ? raw.params : {};
    actions.push({ entityId, service, params });
  }
  return { ok: true, name, actions };
}

export function sceneFromRow(row: Record<string, unknown>): Scene {
  let actions: SceneAction[] = [];
  try {
    const parsed = JSON.parse(String(row.actions ?? "[]")) as unknown;
    if (Array.isArray(parsed)) {
      actions = parsed.filter(isRecord).map((item) => ({
        entityId: String(item.entityId ?? ""),
        service: String(item.service ?? ""),
        params: isRecord(item.params) ? item.params : {}
      }));
    }
  } catch {
    actions = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    sortOrder: Number(row.sort_order ?? 0),
    actions,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

export function sceneRunFromRow(row: Record<string, unknown>): SceneRun {
  let results: SceneRun["results"] = [];
  try {
    const parsed = JSON.parse(String(row.results ?? "[]")) as unknown;
    if (Array.isArray(parsed)) {
      results = parsed.filter(isRecord).map((item) => ({
        entityId: String(item.entityId ?? ""),
        service: String(item.service ?? ""),
        status: String(item.status ?? "failed") as CommandStatus,
        detail: String(item.detail ?? ""),
        ticketId: String(item.ticketId ?? "")
      }));
    }
  } catch {
    results = [];
  }
  return {
    id: String(row.id),
    sceneId: String(row.scene_id),
    sceneName: String(row.scene_name),
    status: String(row.status) as SceneRunStatus,
    detail: String(row.detail),
    results,
    createdAt: String(row.created_at)
  };
}

/** 全部回读确认才算完成；部分确认记为部分完成；一个都没确认记为失败。 */
export function aggregateSceneStatus(results: Array<{ status: CommandStatus }>): SceneRunStatus {
  if (results.length > 0 && results.every((result) => result.status === "confirmed")) {
    return "completed";
  }
  if (results.some((result) => result.status === "confirmed")) {
    return "partial";
  }
  return "failed";
}

export function describeSceneStatus(status: SceneRunStatus): string {
  if (status === "completed") {
    return "全部动作回读确认";
  }
  if (status === "partial") {
    return "部分动作未确认";
  }
  return "执行失败";
}
