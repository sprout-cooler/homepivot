import { describe, expect, it } from "vitest";
import { roomAreaSquareMeters } from "@homepivot/shared";
import { conditionMatches, hashPassword, validateCalibration, validateLayout, verifyPassword } from "../src/index";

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

  it("比例标定按两点距离换算米/像素，并拒绝无效输入", () => {
    const layout = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [{ id: "room-1", name: "客厅", x: 0, y: 0, width: 400, height: 300 }],
      devices: [],
      calibration: { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, lengthM: 5 }
    });
    expect(layout.calibration).not.toBeNull();
    expect(layout.calibration?.metersPerPixel).toBeCloseTo(0.05, 6);
    // scale 与标定结果保持一致，供旧前端或面积统计直接使用。
    expect(layout.scale).toBeCloseTo(0.05, 6);
    expect(layout.calibration?.lengthM).toBe(5);

    const area = roomAreaSquareMeters({ width: 400, height: 300 }, layout.calibration?.metersPerPixel);
    expect(area).toBeCloseTo(300, 6);

    expect(() => validateCalibration({ start: { x: 0, y: 0 }, end: { x: 0, y: 0 }, lengthM: 5 })).toThrow("不能重合");
    expect(() => validateCalibration({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, lengthM: 0 })).toThrow("必须大于 0");
    expect(validateCalibration(null)).toBeNull();
  });

  it("忽略客户端伪造的米/像素值，始终按端点重算", () => {
    const calibration = validateCalibration({
      start: { x: 0, y: 0 },
      end: { x: 200, y: 0 },
      lengthM: 10,
      metersPerPixel: 999
    });
    expect(calibration?.metersPerPixel).toBeCloseTo(0.05, 6);
  });

  it("自由形状房间按顶点重算外接框，忽略客户端伪造的 x/y/width/height", () => {
    const layout = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [{
        id: "room-1",
        name: "L 形",
        x: 999,
        y: 999,
        width: 1,
        height: 1,
        points: [
          { x: 100, y: 100 },
          { x: 300, y: 100 },
          { x: 300, y: 200 },
          { x: 200, y: 200 },
          { x: 200, y: 300 },
          { x: 100, y: 300 }
        ]
      }],
      devices: []
    });
    expect(layout.rooms[0]).toMatchObject({
      x: 100,
      y: 100,
      width: 200,
      height: 200
    });
    expect(layout.rooms[0].points).toHaveLength(6);
  });

  it("自由形状房间拒绝顶点不足、非有限坐标、自交、零面积和越界", () => {
    const base = { name: "test", width: 1000, height: 700, devices: [] };
    const room = (points: unknown) => ({
      id: "room-1",
      name: "测试",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      points
    });

    expect(() => validateLayout({ ...base, rooms: [room([{ x: 0, y: 0 }, { x: 10, y: 0 }])] }))
      .toThrow("至少需要 3 个顶点");
    expect(() => validateLayout({ ...base, rooms: [room([{ x: 0, y: 0 }, { x: Number.NaN, y: 0 }, { x: 10, y: 10 }])] }))
      .toThrow("有限数值");
    expect(() => validateLayout({ ...base, rooms: [room([
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 }
    ])] })).toThrow("不能自交");
    expect(() => validateLayout({ ...base, rooms: [room([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 }
    ])] })).toThrow();
    expect(() => validateLayout({ ...base, rooms: [room([
      { x: 0, y: 0 },
      { x: 1100, y: 0 },
      { x: 1100, y: 100 },
      { x: 0, y: 100 }
    ])] })).toThrow("超出画布范围");
  });

  it("旧矩形房间数据继续兼容，并拒绝零面积与越界", () => {
    const layout = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [{ id: "room-1", name: "客厅", x: 20, y: 30, width: 400, height: 300 }],
      devices: []
    });
    expect(layout.rooms[0]).toEqual({ id: "room-1", name: "客厅", x: 20, y: 30, width: 400, height: 300 });

    expect(() => validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [{ id: "room-1", name: "零面积", x: 0, y: 0, width: 0, height: 100 }],
      devices: []
    })).toThrow("面积必须大于 0");
    expect(() => validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [{ id: "room-1", name: "越界", x: 900, y: 0, width: 200, height: 100 }],
      devices: []
    })).toThrow("超出画布范围");
  });
});
