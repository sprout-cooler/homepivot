/**
 * 实体来源（HA 集成域名）到可读标签的映射，以及界面按来源分组/筛选的纯函数。
 * 来源只用于展示与筛选，实体 ID、布局、规则与白名单里的引用都不受影响。
 */

export const UNKNOWN_SOURCE = "unknown";

/** 常见集成的中文标签；未收录的域名直接显示原始域名。 */
const SOURCE_LABELS: Record<string, string> = {
  xiaomi_miio: "小米米家",
  xiaomi_miot: "小米米家",
  xiaomi_gateway3: "小米网关",
  mqtt: "MQTT",
  zha: "Zigbee（ZHA）",
  zigbee2mqtt: "Zigbee（Z2M）",
  deconz: "Zigbee（deCONZ）",
  tuya: "涂鸦智能",
  esphome: "ESPHome",
  shelly: "Shelly",
  hue: "飞利浦 Hue",
  matter: "Matter",
  homekit_controller: "HomeKit",
  switchbot: "SwitchBot",
  aqara: "Aqara",
  yeelight: "Yeelight",
  sonoff: "Sonoff",
  broadlink: "博联",
  homeassistant: "Home Assistant 内置",
  mobile_app: "Home Assistant App",
  sun: "太阳",
  person: "人员",
  group: "分组",
};

/** 分组排序：常见集成在前，未收录域名居中，未知来源最后。 */
const SOURCE_ORDER = Object.keys(SOURCE_LABELS);

export interface SourceGroup<T> {
  source: string;
  label: string;
  items: T[];
}

export interface SourceOption {
  source: string;
  label: string;
  count: number;
}

/** 取实体来源，空值统一收敛为 unknown。 */
export function entitySource(entity: { source?: string }): string {
  const value = (entity.source ?? "").trim();
  return value || UNKNOWN_SOURCE;
}

/** 来源的可读标签；unknown 显示「未知来源」，未知域名显示原始域名。 */
export function sourceLabel(source: string | null | undefined): string {
  const value = (source ?? "").trim();
  if (!value || value === UNKNOWN_SOURCE) {
    return "未知来源";
  }
  return SOURCE_LABELS[value] ?? value;
}

/** 来源排序权重，供分组与筛选按钮共用。 */
export function sourceRank(source: string): number {
  if (source === UNKNOWN_SOURCE) {
    return 10_000;
  }
  const index = SOURCE_ORDER.indexOf(source);
  return index === -1 ? 1_000 : index;
}

export function compareSources(left: string, right: string): number {
  return sourceRank(left) - sourceRank(right) || left.localeCompare(right);
}

/** 统计出现过的来源及数量，按固定顺序排列。 */
export function listSources<T extends { source?: string }>(items: readonly T[]): SourceOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const source = entitySource(item);
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => compareSources(left, right))
    .map(([source, count]) => ({ source, label: sourceLabel(source), count }));
}

/** 按来源筛选；"all" 或空值表示不筛选。 */
export function filterBySource<T extends { source?: string }>(items: readonly T[], source: string): T[] {
  if (!source || source === "all") {
    return [...items];
  }
  return items.filter((item) => entitySource(item) === source);
}

/** 按来源分组，组内保持原有顺序。 */
export function groupBySource<T extends { source?: string }>(items: readonly T[]): SourceGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const source = entitySource(item);
    const bucket = buckets.get(source);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(source, [item]);
    }
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => compareSources(left, right))
    .map(([source, groupItems]) => ({ source, label: sourceLabel(source), items: groupItems }));
}
