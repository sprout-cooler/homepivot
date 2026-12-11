/**
 * 3D 调控面板定位：纯函数，便于在无浏览器环境验证避让规则。
 *
 * 规则：
 * 1. 优先放在设备下方；下方空间不足时翻到上方；
 * 2. 左右越界时水平平移贴边；上下都放不下时改为左右布局；
 * 3. 任何情况下最终位置都会限制在容器内，保证面板不被视口裁切；
 * 4. 返回箭头相对面板的位置，用于把视觉指向拉回设备。
 */

export interface PanelBox {
  width: number;
  height: number;
}

export interface PanelPoint {
  x: number;
  y: number;
}

export interface PanelPlacementInput {
  /** 设备锚点，容器坐标系（像素）。 */
  anchor: PanelPoint;
  /** 设备光环半径，用于留出视觉间距。 */
  anchorRadius: number;
  container: PanelBox;
  panel: PanelBox;
  /** 面板与容器边缘的最小间距。 */
  margin?: number;
  /** 面板与设备的最小间距。 */
  gap?: number;
  /** 容器高度不足时的最大可用高度，用于判断是否需要左右布局。 */
  maxHeight?: number;
}

export type PanelSide = "below" | "above" | "right" | "left";

export interface PanelPlacement {
  left: number;
  top: number;
  side: PanelSide;
  /** 箭头在面板局部坐标中的位置；null 表示箭头落在面板外，不绘制。 */
  arrow: PanelPoint | null;
}

const DEFAULT_MARGIN = 8;
const DEFAULT_GAP = 10;
const ARROW_INSET = 14;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function overflow(left: number, top: number, container: PanelBox, panel: PanelBox, margin: number): number {
  const right = left + panel.width;
  const bottom = top + panel.height;
  return Math.max(0, margin - left)
    + Math.max(0, right - (container.width - margin))
    + Math.max(0, margin - top)
    + Math.max(0, bottom - (container.height - margin));
}

function arrowFor(side: PanelSide, left: number, top: number, anchor: PanelPoint, panel: PanelBox): PanelPoint | null {
  if (side === "below" || side === "above") {
    const x = clamp(anchor.x - left, ARROW_INSET, panel.width - ARROW_INSET);
    if (x <= ARROW_INSET || x >= panel.width - ARROW_INSET) {
      return null;
    }
    return { x, y: side === "below" ? 0 : panel.height };
  }
  const y = clamp(anchor.y - top, ARROW_INSET, panel.height - ARROW_INSET);
  if (y <= ARROW_INSET || y >= panel.height - ARROW_INSET) {
    return null;
  }
  return { x: side === "right" ? 0 : panel.width, y };
}

/**
 * 计算面板位置。候选顺序为 下方 → 上方 → 右侧 → 左侧，
 * 取溢出面积最小者；溢出相同则保持更靠前的候选（下方优先）。
 */
export function computePanelPlacement(input: PanelPlacementInput): PanelPlacement {
  const margin = input.margin ?? DEFAULT_MARGIN;
  const gap = input.gap ?? DEFAULT_GAP;
  const { anchor, anchorRadius, container, panel } = input;
  const reach = anchorRadius + gap;
  const maxHeight = input.maxHeight ?? container.height - margin * 2;
  const clampedPanel: PanelBox = {
    width: Math.min(panel.width, Math.max(0, container.width - margin * 2)),
    height: Math.min(panel.height, Math.max(0, maxHeight))
  };

  const candidates: Array<{ side: PanelSide; left: number; top: number }> = [
    { side: "below", left: anchor.x - clampedPanel.width / 2, top: anchor.y + reach },
    { side: "above", left: anchor.x - clampedPanel.width / 2, top: anchor.y - reach - clampedPanel.height },
    { side: "right", left: anchor.x + reach, top: anchor.y - clampedPanel.height / 2 },
    { side: "left", left: anchor.x - reach - clampedPanel.width, top: anchor.y - clampedPanel.height / 2 }
  ];

  let best = candidates[0];
  let bestOverflow = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const value = overflow(candidate.left, candidate.top, container, clampedPanel, margin);
    if (value < bestOverflow) {
      best = candidate;
      bestOverflow = value;
    }
  }

  const left = clamp(best.left, margin, Math.max(margin, container.width - clampedPanel.width - margin));
  const top = clamp(best.top, margin, Math.max(margin, container.height - clampedPanel.height - margin));

  return {
    left: Math.round(left),
    top: Math.round(top),
    side: best.side,
    arrow: arrowFor(best.side, left, top, anchor, clampedPanel)
  };
}
