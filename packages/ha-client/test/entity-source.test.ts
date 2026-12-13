import { describe, expect, it } from "vitest";
import {
  HaClient,
  UNKNOWN_SOURCE,
  inferEntitySource,
  parseEntityRegistry,
  resolveEntitySource
} from "../src/index";

describe("实体注册表解析", () => {
  it("按 entity_id 提取集成域名，忽略缺项与非法条目", () => {
    const registry = parseEntityRegistry([
      { entity_id: "light.living", platform: "xiaomi_miio", domain: "light" },
      { entity_id: " fan.bedroom ", platform: "mqtt" },
      { entity_id: "cover.window", platform: "" },
      { entity_id: "", platform: "tuya" },
      { entity_id: "climate.hall" },
      null,
      "bad"
    ]);
    expect([...registry.entries()]).toEqual([
      ["light.living", "xiaomi_miio"],
      ["fan.bedroom", "mqtt"]
    ]);
  });

  it("注册表不是数组时返回空映射", () => {
    expect(parseEntityRegistry(null).size).toBe(0);
    expect(parseEntityRegistry({ result: [] }).size).toBe(0);
  });
});

describe("实体来源回退", () => {
  it("注册表命中时使用集成域名", () => {
    const registry = new Map([["light.living", "xiaomi_miio"]]);
    expect(resolveEntitySource("light.living", registry)).toBe("xiaomi_miio");
  });

  it("注册表缺项时按 entity_id 前缀推断，无法推断回退 unknown", () => {
    expect(inferEntitySource("sun.sun")).toBe("sun");
    expect(inferEntitySource("person.kwink")).toBe("person");
    expect(inferEntitySource("group.living")).toBe("group");
    expect(inferEntitySource("light.unknown_device")).toBe(UNKNOWN_SOURCE);
    expect(resolveEntitySource("light.unknown_device", new Map())).toBe(UNKNOWN_SOURCE);
  });
});

describe("模拟 HA 的来源数据", () => {
  it("刷新注册表后模拟实体带来源，状态变化不丢失来源", async () => {
    const client = new HaClient({ url: "", token: "", mode: "mock" });
    expect(await client.refreshEntityRegistry()).toBe(true);

    const entities = await client.fetchStates();
    const sources = new Map(entities.map((entity) => [entity.id, entity.source]));
    expect(sources.get("light.living")).toBe("xiaomi_miio");
    expect(sources.get("fan.bedroom")).toBe("mqtt");
    expect(sources.get("cover.window")).toBe("tuya");
    expect(sources.get("climate.hall")).toBe("zha");

    const next = client.setMockState("light.living", "on");
    expect(next.source).toBe("xiaomi_miio");
    expect((await client.readBack("light.living"))?.source).toBe("xiaomi_miio");
  });

  it("真实模式缺少地址时注册表刷新返回 false 而不是抛错", async () => {
    const client = new HaClient({ url: "", token: "", mode: "live" });
    await expect(client.refreshEntityRegistry(50)).resolves.toBe(false);
  });
});
