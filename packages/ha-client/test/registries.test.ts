import { describe, expect, it } from "vitest";
import {
  buildRegistrySnapshot,
  emptyRegistrySnapshot,
  reconnectDelay,
  resolveEntityArea
} from "../src/index";

describe("HA 区域注册表解析", () => {
  const snapshot = buildRegistrySnapshot({
    areas: [
      { area_id: "living", name: "客厅" },
      { area_id: "bedroom", name: "卧室" }
    ],
    devices: [
      { id: "dev-1", area_id: "living" },
      { id: "dev-2", area_id: "bedroom" }
    ],
    entities: [
      { entity_id: "light.a", device_id: "dev-1" },
      // 实体自身的 area_id 覆盖设备所属区域。
      { entity_id: "light.b", device_id: "dev-2", area_id: "living" },
      // 设备不存在 / 实体没有设备也没有区域，都回退为空。
      { entity_id: "sensor.c", device_id: "dev-missing" },
      { entity_id: "switch.d" }
    ]
  });

  it("按实体覆盖 > 设备归属解析区域名称", () => {
    expect(snapshot.available).toBe(true);
    expect(resolveEntityArea(snapshot, "light.a")).toBe("客厅");
    expect(resolveEntityArea(snapshot, "light.b")).toBe("客厅");
  });

  it("缺少设备或区域映射的实体回退为空，不伪造值", () => {
    expect(resolveEntityArea(snapshot, "sensor.c")).toBeNull();
    expect(resolveEntityArea(snapshot, "switch.d")).toBeNull();
    expect(resolveEntityArea(snapshot, "unknown.entity")).toBeNull();
  });

  it("忽略没有名称或没有 id 的脏数据", () => {
    const dirty = buildRegistrySnapshot({
      areas: [{ area_id: "", name: "空" }, { area_id: "x" }, { area_id: "ok", name: "有效" }],
      devices: [{ id: "dev", area_id: "ok" }],
      entities: [{ entity_id: "light.a", device_id: "dev" }, { entity_id: "" }]
    });
    expect(dirty.areas.size).toBe(1);
    expect(resolveEntityArea(dirty, "light.a")).toBe("有效");
  });

  it("注册表不可用时返回空快照而不是抛错", () => {
    const empty = emptyRegistrySnapshot("令牌无权限读取注册表");
    expect(empty).toMatchObject({ available: false, reason: "令牌无权限读取注册表" });
    expect(empty.areas.size).toBe(0);
    expect(resolveEntityArea(empty, "light.a")).toBeNull();
  });
});

describe("断线重连退避", () => {
  it("1 秒起逐次翻倍，最长 30 秒，负数按首次处理", () => {
    expect(reconnectDelay(0)).toBe(1000);
    expect(reconnectDelay(1)).toBe(2000);
    expect(reconnectDelay(2)).toBe(4000);
    expect(reconnectDelay(4)).toBe(16000);
    expect(reconnectDelay(5)).toBe(30000);
    expect(reconnectDelay(9)).toBe(30000);
    expect(reconnectDelay(-3)).toBe(1000);
  });

  it("支持测试自定义基准与上限", () => {
    expect(reconnectDelay(3, 50, 300)).toBe(300);
    expect(reconnectDelay(1, 50, 300)).toBe(100);
  });
});
