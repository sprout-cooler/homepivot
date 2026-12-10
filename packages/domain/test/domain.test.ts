import { describe, expect, it } from "vitest";
import { conditionMatches, hashPassword, validateLayout, verifyPassword } from "../src/index";

describe("领域规则", () => {
  it("密码摘要可以验证原生密码", () => {
    const stored = hashPassword("homepivot-2026");
    expect(verifyPassword("homepivot-2026", stored)).toBe(true);
    expect(verifyPassword("wrong-password", stored)).toBe(false);
  });

  it("条件匹配同时支持数值和字符串比较", () => {
    const entity = {
      id: "sensor.temp",
      domain: "sensor",
      name: "温度",
      area: null,
      state: "23",
      attributes: {},
      updatedAt: new Date().toISOString()
    };
    expect(conditionMatches(entity, { entityId: "sensor.temp", operator: "gt", value: 22 })).toBe(true);
    expect(conditionMatches(entity, { entityId: "sensor.temp", operator: "eq", value: "on" })).toBe(false);
    expect(conditionMatches({ ...entity, id: "sensor.other" }, { entityId: "sensor.temp", operator: "gt", value: 22 })).toBe(false);
  });

  it("布局校验拒绝无效尺寸", () => {
    expect(() => validateLayout({ name: "test", width: 0, height: 100, rooms: [], devices: [] })).toThrow("布局尺寸必须为正数");
  });

  it("布局校验为底图变换补默认值并限制范围", () => {
    const fallback = validateLayout({ name: "test", width: 1000, height: 700, rooms: [], devices: [] });
    expect(fallback.image).toBeNull();
    expect(fallback.imageOpacity).toBe(0.85);
    expect(fallback.imageX).toBe(0);
    expect(fallback.imageY).toBe(0);
    expect(fallback.imageScale).toBe(1);

    const clamped = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      image: "rev-1",
      imageOpacity: 2,
      imageX: 120,
      imageY: -40,
      imageScale: 0.01,
      rooms: [],
      devices: []
    });
    expect(clamped.image).toBe("rev-1");
    expect(clamped.imageOpacity).toBe(1);
    expect(clamped.imageScale).toBe(0.1);
    expect(clamped.imageX).toBe(120);
    expect(clamped.imageY).toBe(-40);
  });
});
