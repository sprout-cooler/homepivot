import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Entity } from "@homepivot/shared";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000"
};
const memberHeaders = {
  "x-trim-username": "member",
  "x-trim-isadmin": "false",
  "x-trim-userid": "1001"
};

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-scenes-"));
  dirs.push(dataDir);
  const context = createContext({ dataDir, gatewayMode: true, gatewayPrefix: "/app/homepivot", socketPath: "" });
  const app = await buildApp(context);
  instances.push({ context, app });
  await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
  await app.inject({
    method: "PUT",
    url: "/api/v1/settings/security",
    headers: { ...adminHeaders, "content-type": "application/json" },
    payload: { allowedTargets: ["light.living", "cover.window", "climate.hall"] }
  });
  return { context, app };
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

function entity(id: string, name: string, state: string, domain = "sensor"): Entity {
  return {
    id,
    domain,
    name,
    area: "客厅",
    state,
    attributes: { friendly_name: name },
    updatedAt: new Date().toISOString()
  };
}

describe("场景 CRUD、排序与执行", () => {
  it("创建/排序/编辑/执行/删除，并记录执行结果与审计", async () => {
    const { context, app } = await setup();
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/scenes",
      headers: adminHeaders,
      payload: {
        name: "回家",
        actions: [
          { entityId: "light.living", service: "light.turn_on", params: {} },
          { entityId: "cover.window", service: "cover.open_cover", params: {} }
        ]
      }
    });
    expect(created.statusCode).toBe(200);
    const scene = created.json();
    expect(scene).toMatchObject({ name: "回家", sortOrder: 0 });
    expect(scene.actions).toHaveLength(2);

    const second = (await app.inject({
      method: "POST",
      url: "/api/v1/scenes",
      headers: adminHeaders,
      payload: { name: "离家", actions: [{ entityId: "light.living", service: "light.turn_off", params: {} }] }
    })).json();
    expect(second.sortOrder).toBe(1);

    const reordered = await app.inject({
      method: "PUT",
      url: "/api/v1/scenes/order",
      headers: adminHeaders,
      payload: { ids: [second.id, scene.id] }
    });
    expect(reordered.statusCode).toBe(200);
    expect(reordered.json().map((item: { name: string }) => item.name)).toEqual(["离家", "回家"]);

    const updated = await app.inject({
      method: "PUT",
      url: `/api/v1/scenes/${scene.id}`,
      headers: adminHeaders,
      payload: { name: "回家（夜间）", actions: [{ entityId: "light.living", service: "light.turn_on", params: {} }] }
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().name).toBe("回家（夜间）");

    const run = await app.inject({ method: "POST", url: `/api/v1/scenes/${scene.id}/run`, headers: adminHeaders });
    expect(run.statusCode).toBe(200);
    const runBody = run.json();
    expect(runBody.status).toBe("completed");
    expect(runBody.results).toHaveLength(1);
    expect(runBody.results[0]).toMatchObject({ entityId: "light.living", service: "light.turn_on", status: "confirmed" });

    const runs = await app.inject({ method: "GET", url: "/api/v1/scene-runs", headers: adminHeaders });
    expect(runs.json()[0]).toMatchObject({ sceneId: scene.id, sceneName: "回家（夜间）", status: "completed" });

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    const actions = audit.json().map((event: { action: string; detail: string }) => `${event.action}:${event.detail}`);
    expect(actions.some((item: string) => item.includes("创建场景"))).toBe(true);
    expect(actions.some((item: string) => item.includes("调整场景顺序"))).toBe(true);
    expect(actions.some((item: string) => item.includes("执行场景"))).toBe(true);

    const removed = await app.inject({ method: "DELETE", url: `/api/v1/scenes/${scene.id}`, headers: adminHeaders });
    expect(removed.statusCode).toBe(200);
    expect(context.scenes().map((item) => item.id)).toEqual([second.id]);
  });

  it("执行未授权动作时记录失败结果，不伪造成功", async () => {
    const { app } = await setup();
    const scene = (await app.inject({
      method: "POST",
      url: "/api/v1/scenes",
      headers: adminHeaders,
      payload: { name: "越权", actions: [{ entityId: "fan.bedroom", service: "fan.turn_on", params: {} }] }
    })).json();
    const run = await app.inject({ method: "POST", url: `/api/v1/scenes/${scene.id}/run`, headers: adminHeaders });
    expect(run.json().status).toBe("failed");
    expect(run.json().results[0].status).toBe("rejected");
  });

  it("校验名称、动作、实体与权限", async () => {
    const { app } = await setup();
    const cases = [
      { name: "", actions: [{ entityId: "light.living", service: "light.turn_on", params: {} }] },
      { name: "空动作", actions: [] },
      { name: "未知实体", actions: [{ entityId: "light.none", service: "light.turn_on", params: {} }] },
      { name: "未知动作", actions: [{ entityId: "light.living", service: "light.explode", params: {} }] }
    ];
    for (const payload of cases) {
      const response = await app.inject({ method: "POST", url: "/api/v1/scenes", headers: adminHeaders, payload });
      expect(response.statusCode).toBe(400);
    }
    const member = await app.inject({
      method: "POST",
      url: "/api/v1/scenes",
      headers: memberHeaders,
      payload: { name: "成员场景", actions: [{ entityId: "light.living", service: "light.turn_on", params: {} }] }
    });
    expect(member.statusCode).toBe(403);
    const list = await app.inject({ method: "GET", url: "/api/v1/scenes", headers: memberHeaders });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([]);
  });
});

describe("站内事件中心", () => {
  it("设备离线/恢复、门锁开启、命令拒绝与规则失败都会生成通知", async () => {
    const { context, app } = await setup();
    // 首次同步不产生通知。
    expect((await app.inject({ method: "GET", url: "/api/v1/notifications", headers: memberHeaders })).json()).toEqual({ items: [], unread: 0 });

    context.upsertEntity(entity("light.living", "客厅灯", "unavailable", "light"), "test");
    context.upsertEntity(entity("light.living", "客厅灯", "on", "light"), "test");
    context.upsertEntity(entity("lock.front", "前门门锁", "locked", "lock"), "test");
    context.upsertEntity(entity("lock.front", "前门门锁", "unlocked", "lock"), "test");
    await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: adminHeaders,
      payload: { entityId: "fan.bedroom", action: "fan.turn_on", params: {} }
    });

    const rule = (await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "会失败的规则",
        conditions: [{ entityId: "light.living", operator: "eq", value: "on" }],
        action: { entityId: "light.living", service: "fan.turn_on", params: {} },
        mode: "auto"
      }
    })).json();
    await app.inject({ method: "POST", url: `/api/v1/rules/${rule.id}/grant`, headers: adminHeaders });
    const lightRow = context.store.db.prepare("SELECT * FROM entities WHERE id = ?").get("light.living") as Record<string, unknown>;
    await context.evaluateRules({
      id: String(lightRow.id),
      domain: String(lightRow.domain),
      name: String(lightRow.name),
      area: lightRow.area === null ? null : String(lightRow.area),
      state: "on",
      attributes: {},
      updatedAt: String(lightRow.updated_at)
    });

    const list = await app.inject({ method: "GET", url: "/api/v1/notifications", headers: memberHeaders });
    expect(list.statusCode).toBe(200);
    const body = list.json();
    expect(body.unread).toBe(5);
    const kinds = body.items.map((item: { kind: string }) => item.kind).sort();
    expect(kinds).toEqual(["command-rejected", "device-offline", "device-online", "lock-opened", "rule-error"]);
    const offline = body.items.find((item: { kind: string }) => item.kind === "device-offline");
    expect(offline).toMatchObject({ entityId: "light.living" });
    expect(offline.title).toContain("客厅灯");

    const read = await app.inject({ method: "POST", url: "/api/v1/notifications/read", headers: memberHeaders });
    expect(read.json().marked).toBe(5);
    const afterRead = await app.inject({ method: "GET", url: "/api/v1/notifications", headers: memberHeaders });
    expect(afterRead.json().unread).toBe(0);

    const memberClear = await app.inject({ method: "DELETE", url: "/api/v1/notifications", headers: memberHeaders });
    expect(memberClear.statusCode).toBe(403);
    const cleared = await app.inject({ method: "DELETE", url: "/api/v1/notifications", headers: adminHeaders });
    expect(cleared.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/v1/notifications", headers: memberHeaders })).json()).toEqual({ items: [], unread: 0 });
  });

  it("只保留最近 100 条通知", async () => {
    const { context } = await setup();
    for (let index = 0; index < 105; index += 1) {
      context.notify("device-offline", `设备 ${index} 离线`, "批量测试");
    }
    const list = context.notifications(200);
    expect(list.items.length).toBe(100);
    expect(list.unread).toBe(100);
    expect(list.items[0].title).toBe("设备 104 离线");
    expect(list.items.at(-1)?.title).toBe("设备 5 离线");
  });
});
