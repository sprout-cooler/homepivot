import { describe, expect, it } from "vitest";
import type { Entity } from "../../../packages/shared/src/index";
import {
  applyOptimistic,
  climateCapabilities,
  colorTempRange,
  currentBrightnessPercent,
  hasDirectionalWind,
  supportsBrightness,
  toggleCommand,
  windOptions
} from "../src/device-control";

function entity(overrides: Partial<Entity> & Pick<Entity, "domain">): Entity {
  return {
    id: `${overrides.domain}.test`,
    name: "测试设备",
    area: null,
    state: "off",
    attributes: {},
    updatedAt: "2026-12-11T00:00:00.000Z",
    ...overrides
  };
}

describe("设备交互模型", () => {
  it("单击开关按当前状态取反，温控返回 null 以打开面板", () => {
    expect(toggleCommand(entity({ domain: "light", state: "off" }))).toEqual({ action: "light.turn_on", params: {} });
    expect(toggleCommand(entity({ domain: "light", state: "on" }))).toEqual({ action: "light.turn_off", params: {} });
    expect(toggleCommand(entity({ domain: "fan", state: "on" }))).toEqual({ action: "fan.turn_off", params: {} });
    expect(toggleCommand(entity({ domain: "cover", state: "open" }))).toEqual({ action: "cover.close_cover", params: {} });
    expect(toggleCommand(entity({ domain: "climate", state: "heat" }))).toBeNull();
    expect(toggleCommand(entity({ domain: "sensor", state: "on" }))).toBeNull();
  });

  it("灯光亮度与色温能力按实体声明启用", () => {
    const light = entity({
      domain: "light",
      state: "on",
      attributes: {
        brightness: 128,
        supported_color_modes: ["brightness", "color_temp"],
        color_temp_kelvin: 3500,
        min_color_temp_kelvin: 2000,
        max_color_temp_kelvin: 6500
      }
    });
    expect(supportsBrightness(light)).toBe(true);
    expect(currentBrightnessPercent(light)).toBe(50);
    expect(colorTempRange(light)).toEqual({ min: 2000, max: 6500, current: 3500 });

    const plain = entity({ domain: "light", attributes: { supported_color_modes: ["onoff"] } });
    expect(supportsBrightness(plain)).toBe(false);
    expect(colorTempRange(plain)).toBeNull();
  });

  it("mireds 色温范围按反比换算成开尔文", () => {
    const light = entity({
      domain: "light",
      attributes: { min_mireds: 153, max_mireds: 500, color_temp: 250 }
    });
    const range = colorTempRange(light);
    expect(range?.min).toBe(2000);
    expect(range?.max).toBe(6536);
    expect(range?.current).toBe(4000);
  });

  it("温控能力与风向枚举来自实体声明", () => {
    const climate = entity({
      domain: "climate",
      state: "heat",
      attributes: {
        temperature: 22,
        current_temperature: 20.5,
        min_temp: 7,
        max_temp: 35,
        target_temp_step: 0.5,
        hvac_modes: ["off", "heat", "cool"],
        fan_modes: ["auto", "high"],
        fan_mode: "auto",
        swing_modes: ["off", "vertical", "horizontal"]
      }
    });
    const caps = climateCapabilities(climate);
    expect(caps.minTemp).toBe(7);
    expect(caps.maxTemp).toBe(35);
    expect(caps.step).toBe(0.5);
    expect(caps.targetTemp).toBe(22);
    expect(caps.hvacModes).toContain("cool");
    expect(caps.fanMode).toBe("auto");

    const plain = windOptions(climate);
    expect(plain).toHaveLength(3);
    expect(plain.every((option) => option.angle === null)).toBe(true);
    expect(hasDirectionalWind(plain)).toBe(false);
    expect(plain.map((option) => option.label)).toEqual(["关闭", "上下", "左右"]);
  });

  it("方向型风向枚举映射到 8 个罗盘扇区", () => {
    const climate = entity({
      domain: "climate",
      attributes: { swing_modes: ["1", "2", "3", "4", "5", "6", "7", "8"] }
    });
    const options = windOptions(climate);
    expect(options.map((option) => option.angle)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(hasDirectionalWind(options)).toBe(true);
  });

  it("乐观更新立即反映亮度、温度、风速与风向", () => {
    const light = entity({ domain: "light", state: "off" });
    const lit = applyOptimistic(light, "light.turn_on", { brightness_pct: 60, color_temp_kelvin: 3000 });
    expect(lit.state).toBe("on");
    expect(lit.attributes.brightness).toBe(153);
    expect(lit.attributes.color_temp_kelvin).toBe(3000);

    const climate = entity({ domain: "climate", state: "heat", attributes: { temperature: 20 } });
    expect(applyOptimistic(climate, "climate.set_temperature", { temperature: 24 }).attributes.temperature).toBe(24);
    expect(applyOptimistic(climate, "climate.set_fan_mode", { fan_mode: "high" }).attributes.fan_mode).toBe("high");
    expect(applyOptimistic(climate, "climate.set_swing_mode", { swing_mode: "vertical" }).attributes.swing_mode).toBe("vertical");
    expect(applyOptimistic(climate, "climate.set_hvac_mode", { hvac_mode: "cool" }).state).toBe("cool");
    expect(applyOptimistic(entity({ domain: "fan" }), "fan.set_percentage", { percentage: 30 }).attributes.percentage).toBe(30);
  });
});
