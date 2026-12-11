import { describe, expect, it } from "vitest";
import { computePanelPlacement } from "../src/panel-placement";

const container = { width: 900, height: 600 };
const panel = { width: 286, height: 260 };

describe("调控面板定位避让", () => {
  it("空间充足时放在设备下方，箭头指回设备", () => {
    const placement = computePanelPlacement({
      anchor: { x: 400, y: 200 },
      anchorRadius: 12,
      container,
      panel
    });
    expect(placement.side).toBe("below");
    expect(placement.top).toBe(222);
    expect(placement.left).toBe(400 - 143);
    expect(placement.arrow).toEqual({ x: 143, y: 0 });
  });

  it("下方空间不足时翻到上方，不被底部裁切", () => {
    const placement = computePanelPlacement({
      anchor: { x: 400, y: 560 },
      anchorRadius: 12,
      container,
      panel
    });
    expect(placement.side).toBe("above");
    expect(placement.top).toBe(560 - 22 - 260);
    expect(placement.top + panel.height).toBeLessThanOrEqual(container.height - 8 + 1e-6);
    expect(placement.arrow?.y).toBe(panel.height);
  });

  it("左右越界时水平贴边并保持箭头可见", () => {
    const right = computePanelPlacement({
      anchor: { x: 880, y: 200 },
      anchorRadius: 12,
      container,
      panel
    });
    expect(right.left + panel.width).toBeLessThanOrEqual(container.width - 8 + 1e-6);
    expect(right.arrow).not.toBeNull();

    const left = computePanelPlacement({
      anchor: { x: 10, y: 200 },
      anchorRadius: 12,
      container,
      panel
    });
    expect(left.left).toBeGreaterThanOrEqual(8);
  });

  it("上下都放不下时改为左右布局", () => {
    const heightConstrained = { width: 900, height: 240 };
    const placement = computePanelPlacement({
      anchor: { x: 450, y: 120 },
      anchorRadius: 12,
      container: heightConstrained,
      panel: { width: 240, height: 200 }
    });
    expect(["right", "left"]).toContain(placement.side);
    expect(placement.top).toBeGreaterThanOrEqual(8);
    expect(placement.top + 200).toBeLessThanOrEqual(heightConstrained.height - 8 + 1e-6);
  });

  it("窄屏容器里面板宽度收敛到可用宽度，不会横向溢出", () => {
    const narrow = { width: 300, height: 600 };
    const placement = computePanelPlacement({
      anchor: { x: 150, y: 120 },
      anchorRadius: 10,
      container: narrow,
      panel
    });
    expect(placement.left).toBeGreaterThanOrEqual(8);
    expect(placement.left + Math.min(panel.width, narrow.width - 16)).toBeLessThanOrEqual(narrow.width - 8 + 1e-6);
  });

  it("锚点贴近角落时仍落在容器安全区内，且箭头落在面板内", () => {
    const placements = [
      computePanelPlacement({ anchor: { x: 4, y: 4 }, anchorRadius: 10, container, panel }),
      computePanelPlacement({ anchor: { x: 896, y: 4 }, anchorRadius: 10, container, panel }),
      computePanelPlacement({ anchor: { x: 4, y: 596 }, anchorRadius: 10, container, panel }),
      computePanelPlacement({ anchor: { x: 896, y: 596 }, anchorRadius: 10, container, panel })
    ];
    for (const placement of placements) {
      expect(placement.left).toBeGreaterThanOrEqual(8);
      expect(placement.left + panel.width).toBeLessThanOrEqual(container.width - 8 + 1e-6);
      expect(placement.top).toBeGreaterThanOrEqual(8);
      expect(placement.top + panel.height).toBeLessThanOrEqual(container.height - 8 + 1e-6);
      if (placement.arrow) {
        expect(placement.arrow.x).toBeGreaterThanOrEqual(0);
        expect(placement.arrow.x).toBeLessThanOrEqual(panel.width);
        expect(placement.arrow.y).toBeGreaterThanOrEqual(0);
        expect(placement.arrow.y).toBeLessThanOrEqual(panel.height);
      }
    }
  });
});
