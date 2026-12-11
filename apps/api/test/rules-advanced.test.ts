import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

const dirs: string[] = [];
const instances: Array<{ context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> }> = [];

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-rules-"));
  dirs.push(dataDir);
  const context = createContext({ dataDir, gatewayMode: true, gatewayPrefix: "/app/homepivot", socketPath: "" });
  const app = await buildApp(context);
  instances.push({ context, app });
  return { context, app };
}

afterEach(async () => {
  while (instances.length > 0) {
    const instance = instances.pop() as { context: ReturnType<typeof createContext>; app: Awaited<ReturnType<typeof buildApp>> };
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

async function sleep(ms = 350): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("规则启停与多条件", () => {
  it("停用规则不参与评估，启停都写入审计", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "客厅灯开启时关闭",
        condition: { entityId: "light.living", operator: "eq", value: "on" },
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });
    expect(created.statusCode).toBe(200);
    const id = created.json().id as string;

    const disabled = await app.inject({
      method: "PATCH",
      url: `/api/v1/rules/${id}`,
      headers: adminHeaders,
      payload: { enabled: false }
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().enabled).toBe(false);

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await sleep();
    let runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(0);

    const audit = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    expect(audit.json().some((event: { detail: string }) => event.detail.includes("停用规则"))).toBe(true);

    await app.inject({
      method: "PATCH",
      url: `/api/v1/rules/${id}`,
      headers: adminHeaders,
      payload: { enabled: true }
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "off" }
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await sleep();
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json().some((run: { status: string }) => run.status === "suggested")).toBe(true);

    const auditAfter = await app.inject({ method: "GET", url: "/api/v1/audit", headers: adminHeaders });
    expect(auditAfter.json().some((event: { detail: string }) => event.detail.includes("启用规则"))).toBe(true);
  });

  it("多条件规则必须全部满足才触发，并在运行记录中带出命中条件", async () => {
    const { app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "灯和风扇都开时关闭灯",
        conditions: [
          { entityId: "light.living", operator: "eq", value: "on" },
          { entityId: "fan.bedroom", operator: "eq", value: "on" }
        ],
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().conditions).toHaveLength(2);
    expect(created.json().condition.entityId).toBe("light.living");

    const listed = await app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders });
    expect(listed.json()[0].conditions).toHaveLength(2);

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await sleep();
    let runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(0);

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/fan.bedroom/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await sleep();
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    const matched = runs.json().filter((run: { status: string }) => run.status === "suggested");
    expect(matched).toHaveLength(1);
    expect(matched[0].matchedConditions).toHaveLength(2);
    expect(matched[0].detail).toContain("命中条件");
  });

  it("时间触发按所在时区计算，记录运行结果且同一时间槽不重复", async () => {
    const { context, app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    const location = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/location",
      headers: adminHeaders,
      payload: { latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" }
    });
    expect(location.statusCode).toBe(200);
    expect(location.json().configured).toBe(true);

    const invalid = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/location",
      headers: adminHeaders,
      payload: { latitude: 100, longitude: 121.47, timezone: "Asia/Shanghai" }
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("INVALID_LOCATION");

    const created = await app.inject({
      method: "POST",
      url: "/api/v1/rules",
      headers: adminHeaders,
      payload: {
        name: "早七点半提醒",
        triggerType: "time",
        timeTrigger: { kind: "clock", at: "07:30" },
        conditions: [{ entityId: "light.living", operator: "eq", value: "on" }],
        action: { entityId: "light.living", service: "light.turn_off", params: {} }
      }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().triggerType).toBe("time");

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    // 实时状态评估不处理时间触发规则。
    await sleep();
    let runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(0);

    const firstTick = new Date("2026-12-11T07:30:10+08:00");
    await context.evaluateTimeRules(firstTick);
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(1);
    expect(runs.json()[0].trigger).toBe("time");
    expect(runs.json()[0].status).toBe("suggested");
    expect(runs.json()[0].matchedConditions).toHaveLength(1);

    // 同一分钟重复调度不重复写入。
    await context.evaluateTimeRules(firstTick);
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(1);

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "off" }
    });
    await context.evaluateTimeRules(new Date("2026-12-12T07:30:10+08:00"));
    runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    const skipped = runs.json().filter((run: { status: string }) => run.status === "skipped");
    expect(skipped).toHaveLength(1);
    expect(skipped[0].detail).toContain("条件未全部满足");
  });

  it("旧版单条件规则直接入库存量数据仍按原行为评估", async () => {
    const { context, app } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/entities/sync", headers: adminHeaders });
    context.store.db.prepare(`
      INSERT INTO rules(id, name, condition, action, mode, enabled, granted_by, created_at)
      VALUES(?, ?, ?, ?, 'suggest', 1, NULL, ?)
    `).run(
      "legacy-rule",
      "旧规则",
      JSON.stringify({ entityId: "light.living", operator: "eq", value: "on" }),
      JSON.stringify({ entityId: "light.living", service: "light.turn_off", params: {} }),
      new Date().toISOString()
    );

    const listed = await app.inject({ method: "GET", url: "/api/v1/rules", headers: adminHeaders });
    const rule = listed.json()[0];
    expect(rule.conditions).toBeUndefined();
    expect(rule.triggerType).toBe("state");
    expect(rule.condition.entityId).toBe("light.living");

    await app.inject({
      method: "POST",
      url: "/api/v1/mock/entities/light.living/state",
      headers: adminHeaders,
      payload: { state: "on" }
    });
    await sleep();
    const runs = await app.inject({ method: "GET", url: "/api/v1/rule-runs", headers: adminHeaders });
    expect(runs.json()).toHaveLength(1);
    expect(runs.json()[0].status).toBe("suggested");
    expect(runs.json()[0].matchedConditions).toHaveLength(1);
  });
});
