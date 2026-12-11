/**
 * 3D 渲染能力检测与回退策略。
 *
 * WebGL 是增强路径：没有 WebGL、明显低端的设备或用户手动选择时回退到
 * SVG 轴测视图，保证功能完整、操作手感一致。检测函数只在这里做浏览器判断，
 * 决策本身是纯函数，便于单测。
 */

export type RenderMode = "webgl" | "svg";
export type RenderPreference = "auto" | "webgl" | "svg";

export interface RenderCapability {
  /** 浏览器是否真的能创建 WebGL 上下文。 */
  webgl: boolean;
  /** 低端设备（内存/核心数偏低或开启省流）。 */
  lowEnd: boolean;
  preference: RenderPreference;
}

/**
 * 决策顺序：
 * 1. 用户显式选择 SVG，永远尊重；
 * 2. 没有 WebGL 上下文，只能 SVG；
 * 3. 用户显式选择 WebGL，即使低端也按用户意愿尝试（失败时由运行时再降级）；
 * 4. 自动模式下低端设备回退 SVG，其余使用 WebGL。
 */
export function resolveRenderMode(capability: RenderCapability): RenderMode {
  if (capability.preference === "svg" || !capability.webgl) {
    return "svg";
  }
  if (capability.preference === "webgl") {
    return "webgl";
  }
  return capability.lowEnd ? "svg" : "webgl";
}

const RENDER_PREFERENCE_KEY = "homepivot:3d-renderer";

export function readRenderPreference(): RenderPreference {
  try {
    const value = window.localStorage.getItem(RENDER_PREFERENCE_KEY);
    if (value === "auto" || value === "webgl" || value === "svg") {
      return value;
    }
  } catch {
    // 隐私模式无法读取，按自动处理。
  }
  return "auto";
}

export function writeRenderPreference(preference: RenderPreference): void {
  try {
    window.localStorage.setItem(RENDER_PREFERENCE_KEY, preference);
  } catch {
    // 无法持久化时保持本次会话内的选择。
  }
}

/** 真实创建一次 WebGL 上下文，失败即视为不支持（部分老设备会返回 null）。 */
export function detectWebGLSupport(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2")
      ?? canvas.getContext("webgl")
      ?? canvas.getContext("experimental-webgl");
    if (!context) {
      return false;
    }
    // 主动释放上下文，避免检测本身占用一个 WebGL slot。
    const lose = (context as WebGLRenderingContext).getExtension("WEBGL_lose_context");
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
}

interface DeviceHints {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
}

/** 低端判定偏保守：只有明显资源不足才放弃 WebGL，避免误伤普通笔记本。 */
export function isLowEndDevice(hints: DeviceHints = {}): boolean {
  const memory = typeof hints.deviceMemory === "number" ? hints.deviceMemory : undefined;
  const cores = typeof hints.hardwareConcurrency === "number" ? hints.hardwareConcurrency : undefined;
  if (hints.saveData) {
    return true;
  }
  if (memory !== undefined && memory > 0 && memory <= 2) {
    return true;
  }
  return cores !== undefined && cores > 0 && cores <= 2;
}

export function detectLowEndDevice(): boolean {
  if (typeof navigator === "undefined") {
    return true;
  }
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  return isLowEndDevice({
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    saveData: nav.connection?.saveData
  });
}
