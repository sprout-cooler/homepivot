import { describe, expect, it } from "vitest";
import {
  DEVICE_MODEL_SPECS,
  deviceModelForDomain,
  deviceModelSpec,
  deviceMountHeightM,
  isDeviceModelId,
  resolveDeviceModel
} from "../src/device-models";

describe("设备模型目录", () => {
  it("8 个设备模型，ID 唯一且都有发光部件", () => {
    expect(DEVICE_MODEL_SPECS).toHaveLength(8);
    expect(new Set(DEVICE_MODEL_SPECS.map((spec) => spec.id)).size).toBe(8);
    for (const spec of DEVICE_MODEL_SPECS) {
      expect(spec.primitives.length).toBeGreaterThan(0);
      expect(spec.primitives.some((primitive) => primitive.glow === true)).toBe(true);
      expect(spec.hitRadiusM).toBeGreaterThan(0.1);
      expect(spec.halo.scale).toBeGreaterThan(0);
      expect(isDeviceModelId(spec.id)).toBe(true);
    }
    expect(isDeviceModelId("sofa")).toBe(false);
    expect(isDeviceModelId(null)).toBe(false);
  });

  it("落地 / 吸顶 / 壁挂的安装高度正确", () => {
    const height = 2.7;
    expect(deviceMountHeightM(deviceModelSpec("ceiling-light"), height)).toBeCloseTo(height, 6);
    expect(deviceMountHeightM(deviceModelSpec("pendant-light"), height)).toBeCloseTo(height, 6);
    expect(deviceMountHeightM(deviceModelSpec("floor-lamp"), height)).toBe(0);
    expect(deviceMountHeightM(deviceModelSpec("floor-ac"), height)).toBe(0);
    expect(deviceMountHeightM(deviceModelSpec("wall-ac"), height)).toBeCloseTo(2.15, 6);
    expect(deviceMountHeightM(deviceModelSpec("soundbar"), height)).toBeCloseTo(0.95, 6);
    // 墙高不足时壁挂模型压回墙内，不穿出天花板。
    expect(deviceMountHeightM(deviceModelSpec("wall-ac"), 1.5)).toBeCloseTo(1.2, 6);
  });

  it("吸顶模型的最低点在天花板以下，落地模型从地面向上", () => {
    for (const spec of DEVICE_MODEL_SPECS) {
      const anchor = deviceMountHeightM(spec, 2.7);
      for (const primitive of spec.primitives) {
        const half = primitive.shape === "sphere"
          ? primitive.radius
          : primitive.shape === "cylinder"
            ? primitive.height / 2
            : primitive.height / 2;
        expect(anchor + primitive.y - half).toBeGreaterThanOrEqual(-0.01);
        expect(anchor + primitive.y + half).toBeLessThanOrEqual(2.7 + 0.01);
      }
    }
  });

  it("实体类型默认映射：灯 → 灯具、温控 → 空调、播放器 → 音箱，其余通用节点", () => {
    expect(deviceModelForDomain("light")).toBe("ceiling-light");
    expect(deviceModelForDomain("climate")).toBe("wall-ac");
    expect(deviceModelForDomain("media_player")).toBe("smart-speaker");
    expect(deviceModelForDomain("sensor")).toBeNull();
    expect(deviceModelForDomain(undefined)).toBeNull();
  });

  it("手动指定优先于类型映射，非法值回落到自动映射", () => {
    expect(resolveDeviceModel("light", "floor-lamp")).toBe("floor-lamp");
    expect(resolveDeviceModel("light", null)).toBe("ceiling-light");
    expect(resolveDeviceModel("sensor", "soundbar")).toBe("soundbar");
    expect(resolveDeviceModel("sensor", null)).toBeNull();
    // 非法字符串按自动映射处理，不会渲染出未知模型。
    expect(resolveDeviceModel("climate", "not-a-model" as never)).toBe("wall-ac");
  });
});
