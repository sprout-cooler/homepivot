import type { LayoutDeviceModel } from "../../../packages/shared/src/index";

/**
 * 设备落点的程序化低多边形模型。
 *
 * 家具库里的「设备」分类与 3D 设备落点共用这一份目录：每件设备由若干米制
 * 基本体拼成（长方体 / 圆柱 / 球），并声明安装方式（落地 / 吸顶 / 壁挂）。
 * 这里只描述数据，不引用 three.js，WebGL 层按基本体组装网格。
 */

export type DeviceModelMount = "floor" | "ceiling" | "wall";

export type DeviceMaterial = "shell" | "shade" | "metal" | "glass" | "vent" | "accent";

interface PrimitiveBase {
  material: DeviceMaterial;
  /** 相对安装锚点的偏移（米）。 */
  x: number;
  y: number;
  z: number;
  /** 该部件随设备开关发光。 */
  glow?: boolean;
}

export type DeviceModelPrimitive =
  | (PrimitiveBase & { shape: "box"; width: number; height: number; depth: number; round?: number })
  | (PrimitiveBase & { shape: "cylinder"; radiusTop: number; radiusBottom: number; height: number; segments?: number })
  | (PrimitiveBase & { shape: "sphere"; radius: number });

export interface DeviceModelSpec {
  id: LayoutDeviceModel;
  label: string;
  mount: DeviceModelMount;
  /**
   * 安装锚点离地高度（米）：
   * - floor：固定为 0；
   * - wall：墙面安装点的高度；
   * - ceiling：吸顶/吊线长度，锚点 = 天花板 - 该值。
   */
  mountHeightM: number;
  /** 交互命中球半径（米）。 */
  hitRadiusM: number;
  /** 光晕与光源相对锚点的高度与尺寸（米）。 */
  halo: { y: number; scale: number };
  primitives: DeviceModelPrimitive[];
}

export const DEVICE_MODEL_SPECS: readonly DeviceModelSpec[] = [
  {
    id: "ceiling-light",
    label: "吸顶灯",
    mount: "ceiling",
    mountHeightM: 0,
    hitRadiusM: 0.32,
    halo: { y: -0.1, scale: 0.9 },
    primitives: [
      { shape: "cylinder", material: "shell", x: 0, y: -0.03, z: 0, radiusTop: 0.3, radiusBottom: 0.3, height: 0.06 },
      { shape: "cylinder", material: "shade", x: 0, y: -0.075, z: 0, radiusTop: 0.26, radiusBottom: 0.26, height: 0.03, glow: true }
    ]
  },
  {
    id: "pendant-light",
    label: "吊灯",
    mount: "ceiling",
    mountHeightM: 0,
    hitRadiusM: 0.38,
    halo: { y: -0.66, scale: 0.85 },
    primitives: [
      { shape: "cylinder", material: "metal", x: 0, y: -0.25, z: 0, radiusTop: 0.012, radiusBottom: 0.012, height: 0.5 },
      { shape: "cylinder", material: "shade", x: 0, y: -0.62, z: 0, radiusTop: 0.07, radiusBottom: 0.26, height: 0.3, glow: true },
      { shape: "sphere", material: "shade", x: 0, y: -0.6, z: 0, radius: 0.07, glow: true }
    ]
  },
  {
    id: "floor-lamp",
    label: "落地灯",
    mount: "floor",
    mountHeightM: 0,
    hitRadiusM: 0.85,
    halo: { y: 1.42, scale: 0.9 },
    primitives: [
      { shape: "cylinder", material: "metal", x: 0, y: 0.015, z: 0, radiusTop: 0.19, radiusBottom: 0.19, height: 0.03 },
      { shape: "cylinder", material: "metal", x: 0, y: 0.67, z: 0, radiusTop: 0.018, radiusBottom: 0.018, height: 1.28 },
      { shape: "cylinder", material: "shade", x: 0, y: 1.47, z: 0, radiusTop: 0.14, radiusBottom: 0.18, height: 0.3, glow: true }
    ]
  },
  {
    id: "table-lamp",
    label: "台灯",
    mount: "floor",
    mountHeightM: 0,
    hitRadiusM: 0.32,
    halo: { y: 0.4, scale: 0.55 },
    primitives: [
      { shape: "cylinder", material: "metal", x: 0, y: 0.01, z: 0, radiusTop: 0.1, radiusBottom: 0.1, height: 0.02 },
      { shape: "cylinder", material: "metal", x: 0, y: 0.16, z: 0, radiusTop: 0.014, radiusBottom: 0.014, height: 0.3 },
      { shape: "cylinder", material: "shade", x: 0, y: 0.39, z: 0, radiusTop: 0.08, radiusBottom: 0.12, height: 0.18, glow: true }
    ]
  },
  {
    id: "wall-ac",
    label: "壁挂空调",
    mount: "wall",
    mountHeightM: 2.15,
    hitRadiusM: 0.5,
    halo: { y: 0.14, scale: 0.5 },
    primitives: [
      { shape: "box", material: "shell", x: 0, y: 0.14, z: 0, width: 0.9, height: 0.28, depth: 0.2, round: 0.04 },
      { shape: "box", material: "vent", x: 0, y: 0.04, z: 0.095, width: 0.78, height: 0.05, depth: 0.02 },
      { shape: "box", material: "shell", x: 0, y: 0.285, z: 0, width: 0.88, height: 0.02, depth: 0.18, round: 0.01 },
      { shape: "sphere", material: "accent", x: 0.36, y: 0.06, z: 0.101, radius: 0.016, glow: true }
    ]
  },
  {
    id: "floor-ac",
    label: "柜式空调",
    mount: "floor",
    mountHeightM: 0,
    hitRadiusM: 1.1,
    halo: { y: 1.5, scale: 0.6 },
    primitives: [
      { shape: "box", material: "shell", x: 0, y: 0.875, z: 0, width: 0.45, height: 1.75, depth: 0.35, round: 0.04 },
      { shape: "box", material: "vent", x: 0, y: 1.35, z: 0.172, width: 0.3, height: 0.6, depth: 0.02 },
      { shape: "box", material: "accent", x: 0, y: 1.77, z: 0, width: 0.45, height: 0.04, depth: 0.36, round: 0.01 },
      { shape: "sphere", material: "accent", x: 0.16, y: 0.9, z: 0.178, radius: 0.02, glow: true }
    ]
  },
  {
    id: "smart-speaker",
    label: "智能音箱",
    mount: "floor",
    mountHeightM: 0,
    hitRadiusM: 0.3,
    halo: { y: 0.16, scale: 0.45 },
    primitives: [
      { shape: "cylinder", material: "shell", x: 0, y: 0.1, z: 0, radiusTop: 0.085, radiusBottom: 0.085, height: 0.2 },
      { shape: "cylinder", material: "metal", x: 0, y: 0.2075, z: 0, radiusTop: 0.09, radiusBottom: 0.09, height: 0.015 },
      { shape: "cylinder", material: "accent", x: 0, y: 0.218, z: 0, radiusTop: 0.062, radiusBottom: 0.062, height: 0.01, glow: true }
    ]
  },
  {
    id: "soundbar",
    label: "回音壁",
    mount: "wall",
    mountHeightM: 0.95,
    hitRadiusM: 0.55,
    halo: { y: 0.05, scale: 0.5 },
    primitives: [
      { shape: "box", material: "shell", x: 0, y: 0.045, z: 0, width: 1, height: 0.09, depth: 0.1, round: 0.05 },
      { shape: "box", material: "vent", x: 0, y: 0.045, z: 0.051, width: 0.9, height: 0.04, depth: 0.005 },
      { shape: "sphere", material: "accent", x: -0.42, y: 0.045, z: 0.052, radius: 0.012, glow: true },
      { shape: "sphere", material: "accent", x: 0.42, y: 0.045, z: 0.052, radius: 0.012, glow: true }
    ]
  }
];

const SPEC_BY_ID = new Map(DEVICE_MODEL_SPECS.map((spec) => [spec.id, spec]));

export function deviceModelSpec(id: LayoutDeviceModel): DeviceModelSpec {
  return SPEC_BY_ID.get(id) ?? DEVICE_MODEL_SPECS[0];
}

export function isDeviceModelId(value: unknown): value is LayoutDeviceModel {
  return typeof value === "string" && SPEC_BY_ID.has(value as LayoutDeviceModel);
}

/**
 * 实体类型 → 默认设备模型：灯 → 吸顶灯、温控 → 壁挂空调、播放器 → 智能音箱，
 * 其余实体（传感器、开关等）回退为通用节点。
 */
export function deviceModelForDomain(domain: string | null | undefined): LayoutDeviceModel | null {
  if (domain === "light") {
    return "ceiling-light";
  }
  if (domain === "climate") {
    return "wall-ac";
  }
  if (domain === "media_player") {
    return "smart-speaker";
  }
  return null;
}

/** 手动指定优先，否则按实体类型自动映射；两者都没有时返回 null（通用节点）。 */
export function resolveDeviceModel(
  domain: string | null | undefined,
  override?: LayoutDeviceModel | null
): LayoutDeviceModel | null {
  return isDeviceModelId(override) ? override : deviceModelForDomain(domain);
}

/**
 * 模型安装锚点离地高度（米）：落地为 0，壁挂按安装点，吸顶按天花板下沿。
 * 墙高不足时把吸顶/壁挂模型压回室内，避免穿出天花板。
 */
export function deviceMountHeightM(spec: DeviceModelSpec, wallHeightM: number): number {
  const height = Number.isFinite(wallHeightM) && wallHeightM > 0 ? wallHeightM : 2.7;
  if (spec.mount === "ceiling") {
    return Math.max(0.3, height - Math.max(0, spec.mountHeightM));
  }
  if (spec.mount === "wall") {
    return Math.min(Math.max(0.3, spec.mountHeightM), Math.max(0.3, height - 0.3));
  }
  return 0;
}
