import type { Entity } from "../../../packages/shared/src/index";

/** 设备展示文案：SVG 轴测视图与 WebGL 预览共用，避免两套渲染文案不一致。 */

export const stateLabels: Record<string, string> = {
  on: "开启",
  off: "关闭",
  open: "打开",
  closed: "关闭",
  opening: "打开中",
  closing: "关闭中",
  unavailable: "离线",
  unknown: "未知",
  heat: "制热",
  cool: "制冷",
  auto: "自动",
  heat_cool: "自动",
  dry: "除湿",
  fan_only: "送风"
};

export const domainLabels: Record<string, string> = {
  light: "灯光",
  fan: "风扇",
  cover: "窗帘",
  climate: "温控",
  switch: "开关",
  sensor: "传感器",
  lock: "门锁"
};

export function stateText(entity: Entity): string {
  return stateLabels[entity.state.toLowerCase()] ?? entity.state;
}

export function isControllable(entity: Entity): boolean {
  return entity.domain === "light" || entity.domain === "fan" || entity.domain === "cover" || entity.domain === "climate";
}
