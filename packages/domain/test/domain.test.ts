import { describe, expect, it } from "vitest";
import { roomAreaSquareMeters } from "@homepivot/shared";
import {
  computeSunInstant,
  computeTimeTriggerInstant,
  conditionMatches,
  effectiveRuleConditions,
  hashPassword,
  localDateKey,
  timeTriggerDue,
  validateCalibration,
  validateLayout,
  validateLocationSettings,
  verifyPassword
} from "../src/index";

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

  it("设备落点模型走白名单，未知值回收为自动映射并随备份回填", () => {
    const layout = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [],
      devices: [
        { entityId: "light.a", x: 10, y: 20, model: "floor-lamp" },
        { entityId: "climate.a", x: 30, y: 40, model: "not-a-model" },
        { entityId: "media.a", x: 50, y: 60 }
      ]
    });
    expect(layout.devices[0].model).toBe("floor-lamp");
    expect(layout.devices[1].model).toBeNull();
    expect(layout.devices[2].model).toBeNull();
    // 备份导入同样走 validateLayout，手动指定的模型不会丢。
    const restored = validateLayout(JSON.parse(JSON.stringify(layout)));
    expect(restored.devices[0].model).toBe("floor-lamp");
  });

  it("家具库接受设备类模型", () => {
    const layout = validateLayout({
      name: "test",
      width: 1000,
      height: 700,
      rooms: [],
      devices: [],
      furniture: [
        { id: "f1", kind: "ceiling-light", x: 10, y: 10, widthM: 0.5, depthM: 0.5, rotation: 0, color: null },
        { id: "f2", kind: "soundbar", x: 20, y: 20, widthM: 1, depthM: 0.12, rotation: 0, color: null }
      ]
    });
    expect(layout.furniture?.map((item) => item.kind)).toEqual(["ceiling-light", "soundbar"]);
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

describe("规则多条件与时间触发", () => {
  it("旧规则单条件自动视为一个条件，新规则优先使用 conditions", () => {
    const legacy = {
      condition: { entityId: "light.living", operator: "eq" as const, value: "on" }
    };
    expect(effectiveRuleConditions(legacy)).toHaveLength(1);
    const multi = {
      condition: { entityId: "light.living", operator: "eq" as const, value: "on" },
      conditions: [
        { entityId: "light.living", operator: "eq" as const, value: "on" },
        { entityId: "fan.bedroom", operator: "eq" as const, value: "on" }
      ]
    };
    expect(effectiveRuleConditions(multi)).toHaveLength(2);
  });

  it("固定时间按指定时区换算，不依赖运行进程时区", () => {
    const newYork = validateLocationSettings({ latitude: 40.71, longitude: -74.01, timezone: "America/New_York" });
    const now = new Date("2026-12-11T13:00:00.000Z"); // 纽约本地 08:00（EST）
    const target = computeTimeTriggerInstant({ kind: "clock", at: "07:30" }, now, newYork);
    expect(target?.toISOString()).toBe("2026-12-11T12:30:00.000Z");
    expect(localDateKey(now, newYork.timezone)).toBe("2026-12-11");

    const shanghai = validateLocationSettings({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" });
    const targetShanghai = computeTimeTriggerInstant(
      { kind: "clock", at: "07:30" },
      new Date("2026-12-10T23:00:00.000Z"),
      shanghai
    );
    expect(targetShanghai?.toISOString()).toBe("2026-12-10T23:30:00.000Z");
  });

  it("日出日落计算带偏移，并在到期窗口内只判定一次", () => {
    const shanghai = validateLocationSettings({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" });
    const sunrise = computeSunInstant(new Date("2026-12-11T12:00:00+08:00"), shanghai, "sunrise");
    expect(sunrise).not.toBeNull();
    const local = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(sunrise as Date);
    expect(local.startsWith("2026-12-11")).toBe(true);

    const trigger = { kind: "sun" as const, at: "sunrise", offsetMinutes: 30 };
    const target = computeTimeTriggerInstant(trigger, new Date("2026-12-11T12:00:00+08:00"), shanghai);
    expect(target).not.toBeNull();
    const due = timeTriggerDue(trigger, new Date((target as Date).getTime() + 30_000), shanghai);
    expect(due.due).toBe(true);
    expect(due.slot).toContain("2026-12-11");
    const tooLate = timeTriggerDue(trigger, new Date((target as Date).getTime() + 2 * 60 * 60 * 1000), shanghai);
    expect(tooLate.due).toBe(false);
  });

  it("位置设置拒绝越界经纬度与无效时区", () => {
    expect(() => validateLocationSettings({ latitude: 91, longitude: 0, timezone: "Asia/Shanghai" })).toThrow("纬度");
    expect(() => validateLocationSettings({ latitude: 0, longitude: 181, timezone: "Asia/Shanghai" })).toThrow("经度");
    expect(() => validateLocationSettings({ latitude: 0, longitude: 0, timezone: "Mars/Base" })).toThrow("时区");
    expect(validateLocationSettings({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" }))
      .toEqual({ latitude: 31.23, longitude: 121.47, timezone: "Asia/Shanghai" });
  });

  it("布局保存保留底图锁定状态", () => {
    const saved = validateLayout({
      name: "一层",
      width: 1000,
      height: 700,
      image: "img-1",
      imageOpacity: 0.85,
      imageX: 0,
      imageY: 0,
      imageScale: 1,
      imageLocked: true,
      rooms: [],
      devices: []
    });
    expect(saved.imageLocked).toBe(true);
    const unlocked = validateLayout({ ...saved, imageLocked: false });
    expect(unlocked.imageLocked).toBe(false);
    const missing = validateLayout({ ...saved, imageLocked: undefined });
    expect(missing.imageLocked).toBe(false);
  });
});
