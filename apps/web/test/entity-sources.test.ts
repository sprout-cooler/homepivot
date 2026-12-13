import { describe, expect, it } from "vitest";
import {
  UNKNOWN_SOURCE,
  compareSources,
  entitySource,
  filterBySource,
  groupBySource,
  listSources,
  sourceLabel
} from "../src/entity-sources";

const entities = [
  { id: "light.living", source: "xiaomi_miio" },
  { id: "fan.bedroom", source: "mqtt" },
  { id: "cover.window", source: "tuya" },
  { id: "sensor.unknown", source: UNKNOWN_SOURCE },
  { id: "light.custom", source: "my_custom_integration" },
  { id: "light.no_suffix" }
];

describe("来源标签", () => {
  it("常见集成显示中文标签，未知域名显示原始域名", () => {
    expect(sourceLabel("xiaomi_miio")).toBe("小米米家");
    expect(sourceLabel("xiaomi_miot")).toBe("小米米家");
    expect(sourceLabel("mqtt")).toBe("MQTT");
    expect(sourceLabel("zha")).toBe("Zigbee（ZHA）");
    expect(sourceLabel("tuya")).toBe("涂鸦智能");
    expect(sourceLabel("my_custom_integration")).toBe("my_custom_integration");
  });

  it("空来源与 unknown 显示「未知来源」", () => {
    expect(sourceLabel(UNKNOWN_SOURCE)).toBe("未知来源");
    expect(sourceLabel(undefined)).toBe("未知来源");
    expect(sourceLabel("  ")).toBe("未知来源");
    expect(entitySource({})).toBe(UNKNOWN_SOURCE);
  });
});

describe("来源筛选与分组", () => {
  it("按来源统计数量，未知来源排在最后", () => {
    const options = listSources(entities);
    expect(options[0]).toEqual({ source: "xiaomi_miio", label: "小米米家", count: 1 });
    expect(options[options.length - 1].source).toBe(UNKNOWN_SOURCE);
    // 缺省 source 与显式 unknown 合并为同一组。
    expect(options[options.length - 1].count).toBe(2);
    expect(compareSources(UNKNOWN_SOURCE, "mqtt")).toBeGreaterThan(0);
  });

  it("筛选 all 保留全部，筛选具体来源只保留该来源", () => {
    expect(filterBySource(entities, "all")).toHaveLength(entities.length);
    expect(filterBySource(entities, "mqtt").map((entity) => entity.id)).toEqual(["fan.bedroom"]);
    expect(filterBySource(entities, UNKNOWN_SOURCE).map((entity) => entity.id))
      .toEqual(["sensor.unknown", "light.no_suffix"]);
  });

  it("分组保持组内顺序，并带上可读标签", () => {
    const groups = groupBySource(filterBySource(entities, "all"));
    expect(groups.map((group) => group.source)).toEqual([
      "xiaomi_miio",
      "mqtt",
      "tuya",
      "my_custom_integration",
      UNKNOWN_SOURCE
    ]);
    const unknown = groups[groups.length - 1];
    expect(unknown.label).toBe("未知来源");
    expect(unknown.items.map((entity) => entity.id)).toEqual(["sensor.unknown", "light.no_suffix"]);
  });
});
