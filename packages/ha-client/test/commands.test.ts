import { describe, expect, it } from "vitest";
import { readBackMatches } from "@homepivot/domain";
import { HaClient, actionDescriptor, supportedServices } from "../src/index";

function mockClient(): HaClient {
  return new HaClient({ url: "", token: "", mode: "mock" });
}

describe("命令层动作白名单", () => {
  it("新增的灯光、温控与风扇动作都注册在受支持列表里", () => {
    const services = supportedServices();
    expect(services).toEqual(expect.arrayContaining([
      "light.turn_on",
      "light.turn_off",
      "fan.turn_on",
      "fan.turn_off",
      "fan.set_percentage",
      "cover.open_cover",
      "cover.close_cover",
      "climate.set_temperature",
      "climate.set_fan_mode",
      "climate.set_swing_mode",
      "climate.set_hvac_mode"
    ]));
  });

  it("灯光亮度百分比换算到 HA 的 0–255 亮度", () => {
    const expected = actionDescriptor("light.turn_on")?.expected({ brightness_pct: 50, color_temp_kelvin: 3000 });
    expect(expected).toEqual({ state: "on", attributes: { brightness: 128, color_temp_kelvin: 3000 } });
  });

  it("未提供可选参数时只校验状态", async () => {
    const client = mockClient();
    await client.callService("light.turn_on", "light.living", {});
    const entity = await client.readBack("light.living");
    expect(entity?.state).toBe("on");
    expect(readBackMatches(entity!, "light.turn_on", {})).toBe(true);
  });
});

describe("命令层参数校验与回读", () => {
  it("亮度、色温、温度、风速与风向写入模拟实体并通过回读校验", async () => {
    const client = mockClient();

    await client.callService("light.turn_on", "light.living", { brightness_pct: 40, color_temp_kelvin: 3200 });
    let light = await client.readBack("light.living");
    expect(light?.state).toBe("on");
    expect(light?.attributes.brightness).toBe(102);
    expect(light?.attributes.color_temp_kelvin).toBe(3200);
    expect(readBackMatches(light!, "light.turn_on", { brightness_pct: 40, color_temp_kelvin: 3200 })).toBe(true);

    await client.callService("climate.set_temperature", "climate.hall", { temperature: 23.5 });
    let climate = await client.readBack("climate.hall");
    expect(climate?.attributes.temperature).toBe(23.5);
    expect(readBackMatches(climate!, "climate.set_temperature", { temperature: 23.5 })).toBe(true);

    await client.callService("climate.set_hvac_mode", "climate.hall", { hvac_mode: "cool" });
    climate = await client.readBack("climate.hall");
    expect(climate?.state).toBe("cool");
    expect(readBackMatches(climate!, "climate.set_hvac_mode", { hvac_mode: "cool" })).toBe(true);

    await client.callService("climate.set_fan_mode", "climate.hall", { fan_mode: "high" });
    climate = await client.readBack("climate.hall");
    expect(climate?.attributes.fan_mode).toBe("high");

    await client.callService("climate.set_swing_mode", "climate.hall", { swing_mode: "vertical" });
    climate = await client.readBack("climate.hall");
    expect(climate?.attributes.swing_mode).toBe("vertical");
    expect(readBackMatches(climate!, "climate.set_swing_mode", { swing_mode: "vertical" })).toBe(true);

    await client.callService("fan.set_percentage", "fan.bedroom", { percentage: 60 });
    const fan = await client.readBack("fan.bedroom");
    expect(fan?.attributes.percentage).toBe(60);
    expect(fan?.state).toBe("on");
  });

  it("未知参数、越界数值与非整数会被明确拒绝", async () => {
    const client = mockClient();
    await expect(client.callService("light.turn_on", "light.living", { brightness: 200 }))
      .rejects.toThrow("不支持参数");
    await expect(client.callService("light.turn_on", "light.living", { brightness_pct: 0 }))
      .rejects.toThrow("不能小于 1");
    await expect(client.callService("light.turn_on", "light.living", { brightness_pct: 101 }))
      .rejects.toThrow("不能大于 100");
    await expect(client.callService("light.turn_on", "light.living", { brightness_pct: 12.5 }))
      .rejects.toThrow("必须是整数");
    await expect(client.callService("climate.set_temperature", "climate.hall", { temperature: 99 }))
      .rejects.toThrow("不能大于 50");
    await expect(client.callService("climate.set_fan_mode", "climate.hall", { fan_mode: "" }))
      .rejects.toThrow("必须是有效字符串");
    await expect(client.callService("light.turn_on", "fan.bedroom", { brightness_pct: 50 }))
      .rejects.toThrow("域不匹配");
  });

  it("回读值与预期不符时判定为未确认", async () => {
    const client = mockClient();
    await client.callService("light.turn_on", "light.living", { brightness_pct: 30 });
    const light = await client.readBack("light.living");
    expect(readBackMatches(light!, "light.turn_on", { brightness_pct: 80 })).toBe(false);
    expect(readBackMatches(light!, "light.turn_on", { color_temp_kelvin: 3000 })).toBe(false);
    expect(readBackMatches(light!, "light.turn_off", {})).toBe(false);
  });
});
