import type { Entity } from "../../../packages/shared/src/index";

/**
 * 设备控制模型：把 Home Assistant 实体属性翻译成界面能力。
 *
 * 原则是「能力驱动」：只有实体确实声明支持的属性才启用控件，
 * 风向等枚举按实体实际暴露的模式渲染，不伪造任意角度。
 */

export interface CommandDraft {
  action: string;
  params: Record<string, unknown>;
}

const BRIGHTNESS_MODES = new Set(["brightness", "color_temp", "hs", "xy", "rgb", "rgbw", "rgbww", "white"]);

function attributeNumber(entity: Entity, key: string): number | null {
  const value = entity.attributes[key];
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function attributeStrings(entity: Entity, key: string): string[] {
  const value = entity.attributes[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** 单击设备时的开关动作；不支持开合的域返回 null。 */
export function toggleCommand(entity: Entity): CommandDraft | null {
  const domain = entity.domain;
  const state = entity.state.toLowerCase();
  if (domain === "light" || domain === "fan" || domain === "switch") {
    return { action: `${domain}.${state === "on" ? "turn_off" : "turn_on"}`, params: {} };
  }
  if (domain === "cover") {
    return { action: state === "open" ? "cover.close_cover" : "cover.open_cover", params: {} };
  }
  return null;
}

export function supportsBrightness(entity: Entity): boolean {
  if (entity.domain !== "light") {
    return false;
  }
  if (attributeNumber(entity, "brightness") !== null) {
    return true;
  }
  const modes = attributeStrings(entity, "supported_color_modes");
  return modes.some((mode) => BRIGHTNESS_MODES.has(mode));
}

export function currentBrightnessPercent(entity: Entity): number {
  const brightness = attributeNumber(entity, "brightness");
  if (brightness === null) {
    return 100;
  }
  return Math.round((brightness / 255) * 100);
}

export interface ColorTempRange {
  min: number;
  max: number;
  current: number;
}

/** 色温范围：优先用开尔文属性，其次从 mireds 反算。 */
export function colorTempRange(entity: Entity): ColorTempRange | null {
  if (entity.domain !== "light") {
    return null;
  }
  const modes = attributeStrings(entity, "supported_color_modes");
  const supports = modes.length === 0 || modes.some((mode) => mode === "color_temp" || mode === "color_temp_kelvin");
  if (!supports) {
    return null;
  }
  const minKelvin = attributeNumber(entity, "min_color_temp_kelvin");
  const maxKelvin = attributeNumber(entity, "max_color_temp_kelvin");
  if (minKelvin !== null && maxKelvin !== null && maxKelvin > minKelvin) {
    const current = attributeNumber(entity, "color_temp_kelvin") ?? Math.round((minKelvin + maxKelvin) / 2);
    return { min: Math.round(minKelvin), max: Math.round(maxKelvin), current: Math.round(current) };
  }
  const minMireds = attributeNumber(entity, "min_mireds");
  const maxMireds = attributeNumber(entity, "max_mireds");
  if (minMireds !== null && maxMireds !== null && minMireds > 0 && maxMireds > 0) {
    // mireds 与开尔文成反比：min_mireds 对应最高色温。
    const min = Math.round(1e6 / maxMireds);
    const max = Math.round(1e6 / minMireds);
    const currentMireds = attributeNumber(entity, "color_temp") ?? (minMireds + maxMireds) / 2;
    return { min, max, current: Math.round(1e6 / currentMireds) };
  }
  return null;
}

export interface ClimateCapabilities {
  minTemp: number;
  maxTemp: number;
  step: number;
  targetTemp: number;
  currentTemp: number | null;
  hvacModes: string[];
  hvacMode: string;
  fanModes: string[];
  fanMode: string;
  swingModes: string[];
  swingMode: string;
}

export function climateCapabilities(entity: Entity): ClimateCapabilities {
  const minTemp = attributeNumber(entity, "min_temp") ?? 7;
  const maxTemp = attributeNumber(entity, "max_temp") ?? 35;
  const step = attributeNumber(entity, "target_temp_step") ?? 0.5;
  const targetTemp = attributeNumber(entity, "temperature") ?? Math.round((minTemp + maxTemp) / 2);
  return {
    minTemp,
    maxTemp,
    step: step > 0 ? step : 0.5,
    targetTemp,
    currentTemp: attributeNumber(entity, "current_temperature"),
    hvacModes: attributeStrings(entity, "hvac_modes"),
    hvacMode: entity.state,
    fanModes: attributeStrings(entity, "fan_modes"),
    fanMode: typeof entity.attributes.fan_mode === "string" ? entity.attributes.fan_mode : "",
    swingModes: attributeStrings(entity, "swing_modes"),
    swingMode: typeof entity.attributes.swing_mode === "string" ? entity.attributes.swing_mode : ""
  };
}

/** 风向模式的中文标签；未知枚举原样展示，避免臆造角度。 */
const WIND_LABELS: Record<string, string> = {
  off: "关闭",
  on: "开启",
  auto: "自动",
  vertical: "上下",
  horizontal: "左右",
  both: "上下+左右",
  fixed: "固定",
  swing: "摆动",
  up: "上",
  down: "下",
  left: "左",
  right: "右",
  up_left: "左上",
  up_right: "右上",
  down_left: "左下",
  down_right: "右下"
};

/** 方向枚举 → 罗盘角度（0 为上方，顺时针 45° 一档）。 */
const WIND_ANGLES: Record<string, number> = {
  "1": 0, "2": 45, "3": 90, "4": 135, "5": 180, "6": 225, "7": 270, "8": 315,
  up: 0, north: 0, "上": 0,
  up_right: 45, northeast: 45, "右上": 45,
  right: 90, east: 90, "右": 90,
  down_right: 135, southeast: 135, "右下": 135,
  down: 180, south: 180, "下": 180,
  down_left: 225, southwest: 225, "左下": 225,
  left: 270, west: 270, "左": 270,
  up_left: 315, northwest: 315, "左上": 315
};

export const COMPASS_LABELS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];

export interface WindOption {
  id: string;
  label: string;
  /** 罗盘角度；null 表示非方向型模式（关闭/自动/上下/左右等）。 */
  angle: number | null;
}

/** 从实体的 swing_modes 派生风向选项；没有则返回空数组。 */
export function windOptions(entity: Entity): WindOption[] {
  if (entity.domain !== "climate") {
    return [];
  }
  const modes = attributeStrings(entity, "swing_modes");
  const seen = new Set<string>();
  const options: WindOption[] = [];
  for (const mode of modes) {
    const token = mode.trim().toLowerCase();
    if (!token || seen.has(token)) {
      continue;
    }
    seen.add(token);
    const angle = WIND_ANGLES[token];
    options.push({
      id: mode,
      label: WIND_LABELS[token] ?? mode,
      angle: angle === undefined ? null : angle
    });
  }
  return options;
}

/** 是否有可用于罗盘的方向型选项。 */
export function hasDirectionalWind(options: WindOption[]): boolean {
  return options.filter((option) => option.angle !== null).length >= 2;
}

/**
 * 乐观更新：按动作预期合并实体状态，保证点击后界面立即响应；
 * 服务端确认失败时由调用方用真实状态回滚。
 */
export function applyOptimistic(entity: Entity, action: string, params: Record<string, unknown>): Entity {
  const attributes = { ...entity.attributes };
  let state = entity.state;
  if (action === "light.turn_on") {
    state = "on";
    if (typeof params.brightness_pct === "number") {
      attributes.brightness = Math.round((params.brightness_pct / 100) * 255);
    }
    if (typeof params.color_temp_kelvin === "number") {
      attributes.color_temp_kelvin = params.color_temp_kelvin;
    }
  } else if (action === "light.turn_off" || action === "fan.turn_off") {
    state = "off";
  } else if (action === "fan.turn_on") {
    state = "on";
    if (typeof params.percentage === "number") {
      attributes.percentage = params.percentage;
    }
  } else if (action === "fan.set_percentage") {
    if (typeof params.percentage === "number") {
      attributes.percentage = params.percentage;
      state = params.percentage > 0 ? "on" : "off";
    }
  } else if (action === "cover.open_cover") {
    state = "open";
  } else if (action === "cover.close_cover") {
    state = "closed";
  } else if (action === "climate.set_temperature") {
    if (typeof params.temperature === "number") {
      attributes.temperature = params.temperature;
    }
  } else if (action === "climate.set_fan_mode") {
    if (typeof params.fan_mode === "string") {
      attributes.fan_mode = params.fan_mode;
    }
  } else if (action === "climate.set_hvac_mode") {
    if (typeof params.hvac_mode === "string") {
      state = params.hvac_mode;
    }
  } else if (action === "climate.set_swing_mode") {
    if (typeof params.swing_mode === "string") {
      attributes.swing_mode = params.swing_mode;
    }
  }
  return { ...entity, state, attributes };
}
