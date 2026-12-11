import { describe, expect, it } from "vitest";
import { isLowEndDevice, resolveRenderMode } from "../src/webgl-support";

describe("3D 渲染回退策略", () => {
  it("没有 WebGL 时只能回退 SVG", () => {
    expect(resolveRenderMode({ webgl: false, lowEnd: false, preference: "auto" })).toBe("svg");
    expect(resolveRenderMode({ webgl: false, lowEnd: false, preference: "webgl" })).toBe("svg");
  });

  it("自动模式下低端设备回退 SVG，正常设备使用 WebGL", () => {
    expect(resolveRenderMode({ webgl: true, lowEnd: true, preference: "auto" })).toBe("svg");
    expect(resolveRenderMode({ webgl: true, lowEnd: false, preference: "auto" })).toBe("webgl");
  });

  it("用户显式选择优先于自动判定", () => {
    expect(resolveRenderMode({ webgl: true, lowEnd: false, preference: "svg" })).toBe("svg");
    expect(resolveRenderMode({ webgl: true, lowEnd: true, preference: "webgl" })).toBe("webgl");
  });

  it("低端判定只看明显不足的硬件或省流模式", () => {
    expect(isLowEndDevice({ deviceMemory: 2 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 2 })).toBe(true);
    expect(isLowEndDevice({ saveData: true })).toBe(true);
    expect(isLowEndDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
    expect(isLowEndDevice({})).toBe(false);
  });
});
