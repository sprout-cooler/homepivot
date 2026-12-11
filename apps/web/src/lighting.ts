import type { Entity } from "../../../packages/shared/src/index";
import { colorTempRange, currentBrightnessPercent } from "./device-control";

/**
 * 设备光源模型：把实体状态换算成 3D 场景里的一盏灯。
 *
 * - 亮度来自 light 的 brightness 或 fan 的 percentage，温控/窗帘用固定柔和强度；
 * - 色温来自灯具有效的 color_temp 能力，未知时回退暖白；
 * - 只有实体确实处于活动状态才亮，关闭时强度缓动到 0。
 * 纯函数，便于单测；three.js 只在渲染层消费结果。
 */

export interface DeviceLightTarget {
  entityId: string;
  active: boolean;
  /** 0–1，未开启时为 0。 */
  intensity: number;
  /** 色温开尔文；非灯具使用固定暖白。 */
  kelvin: number;
  /** 相对地面的高度（画布像素）。 */
  height: number;
}

const ACTIVE_STATES = new Set([
  "on",
  "open",
  "opening",
  "heat",
  "cool",
  "heat_cool",
  "auto",
  "dry",
  "fan_only"
]);

export function isActiveState(state: string): boolean {
  return ACTIVE_STATES.has(state.toLowerCase());
}

function numericAttribute(entity: Entity, key: string): number | null {
  const value = entity.attributes[key];
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** 可控设备的活动强度；不可控/只读域返回 0。 */
function deviceIntensity(entity: Entity, active: boolean): number {
  if (!active) {
    return 0;
  }
  if (entity.domain === "light") {
    return Math.max(0.05, currentBrightnessPercent(entity) / 100);
  }
  if (entity.domain === "fan") {
    const percentage = numericAttribute(entity, "percentage");
    return percentage === null ? 0.5 : Math.max(0.1, Math.min(1, percentage / 100));
  }
  if (entity.domain === "cover") {
    const position = numericAttribute(entity, "current_position");
    return position === null ? 0.35 : Math.max(0.12, Math.min(1, position / 100));
  }
  return 0.6;
}

function deviceKelvin(entity: Entity): number {
  if (entity.domain === "light") {
    return colorTempRange(entity)?.current ?? 3000;
  }
  if (entity.domain === "climate") {
    return 2700;
  }
  return 3300;
}

export function deviceLightTarget(entity: Entity, height: number): DeviceLightTarget {
  const controllable = entity.domain === "light"
    || entity.domain === "fan"
    || entity.domain === "cover"
    || entity.domain === "climate";
  const active = controllable && isActiveState(entity.state);
  return {
    entityId: entity.id,
    active,
    intensity: deviceIntensity(entity, active),
    kelvin: deviceKelvin(entity),
    height
  };
}

/** 近似开尔文色温 → 线性 RGB（0–1），使用 Tanner Helland 的经典拟合。 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const value = Math.min(40000, Math.max(1000, Number.isFinite(kelvin) ? kelvin : 3000));
  const temperature = value / 100;
  let red: number;
  let green: number;
  let blue: number;
  if (temperature <= 66) {
    red = 255;
    green = 99.4708025861 * Math.log(temperature) - 161.1195681661;
    blue = temperature <= 19 ? 0 : 138.5177312231 * Math.log(temperature - 10) - 305.0447927307;
  } else {
    red = 329.698727446 * Math.pow(temperature - 60, -0.1332047592);
    green = 288.1221695283 * Math.pow(temperature - 60, -0.0755148492);
    blue = 255;
  }
  return {
    r: Math.min(255, Math.max(0, red)) / 255,
    g: Math.min(255, Math.max(0, green)) / 255,
    b: Math.min(255, Math.max(0, blue)) / 255
  };
}

/** 带阴影的光源上限；其余光源只发光，不产生阴影贴图。 */
export const MAX_SHADOW_LIGHTS = 4;
