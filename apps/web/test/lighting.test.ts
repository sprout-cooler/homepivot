import { describe, expect, it } from "vitest";
import { MAX_SHADOW_LIGHTS, deviceLightTarget, kelvinToRgb } from "../src/lighting";
import type { Entity } from "../../../packages/shared/src/index";

function entity(overrides: Partial<Entity>): Entity {
  return {
    id: "light.living",
    domain: "light",
    name: "客厅灯",
    area: "客厅",
    state: "on",
    attributes: {},
    updatedAt: "2026-12-11T00:00:00.000Z",
    ...overrides
  };
}

describe("设备光源模型", () => {
  it("灯具开启时按亮度换算强度，并按色温取光色", () => {
    const target = deviceLightTarget(entity({
      attributes: { brightness: 128, color_temp_kelvin: 3000, min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 }
    }), 300);
    expect(target.active).toBe(true);
    expect(target.intensity).toBeCloseTo(0.5, 2);
    expect(target.kelvin).toBe(3000);
    expect(target.height).toBe(300);
  });

  it("关闭状态强度为 0，但保留色温供缓动使用", () => {
    const target = deviceLightTarget(entity({ state: "off", attributes: { brightness: 200 } }), 300);
    expect(target.active).toBe(false);
    expect(target.intensity).toBe(0);
    expect(target.kelvin).toBeGreaterThan(0);
  });

  it("风扇用 percentage、窗帘用 current_position，温控按活动状态", () => {
    expect(deviceLightTarget(entity({ domain: "fan", attributes: { percentage: 40 } }), 1).intensity).toBeCloseTo(0.4, 6);
    expect(deviceLightTarget(entity({ domain: "cover", state: "open", attributes: { current_position: 80 } }), 1).intensity)
      .toBeCloseTo(0.8, 6);
    expect(deviceLightTarget(entity({ domain: "climate", state: "heat" }), 1).active).toBe(true);
  });

  it("只读域不发光", () => {
    const target = deviceLightTarget(entity({ domain: "sensor", state: "on" }), 1);
    expect(target.active).toBe(false);
    expect(target.intensity).toBe(0);
  });

  it("色温换算：暖光偏红、冷光偏蓝，边界被夹紧", () => {
    const warm = kelvinToRgb(2700);
    const cool = kelvinToRgb(6500);
    expect(warm.r).toBeGreaterThan(warm.b);
    expect(cool.b).toBeGreaterThan(warm.b);
    for (const value of [kelvinToRgb(500), kelvinToRgb(50000), kelvinToRgb(Number.NaN)]) {
      for (const channel of [value.r, value.g, value.b]) {
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(1);
      }
    }
  });

  it("阴影光源上限固定为 4 盏", () => {
    expect(MAX_SHADOW_LIGHTS).toBe(4);
  });
});
