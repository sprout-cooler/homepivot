import { describe, expect, it } from "vitest";
import {
  detectEnclosedRegionGroups,
  detectEnclosedRegions,
  mapPixelRegionToCanvas,
  rgbaToWallMask
} from "../src/floorplan-detect";

function drawWallRect(
  mask: Uint8Array,
  width: number,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number
): void {
  for (let i = 0; i < rectWidth; i += 1) {
    mask[y * width + x + i] = 1;
    mask[(y + rectHeight - 1) * width + x + i] = 1;
  }
  for (let i = 0; i < rectHeight; i += 1) {
    mask[(y + i) * width + x] = 1;
    mask[(y + i) * width + x + rectWidth - 1] = 1;
  }
}

function fillWallRect(
  mask: Uint8Array,
  width: number,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number
): void {
  for (let row = 0; row < rectHeight; row += 1) {
    for (let column = 0; column < rectWidth; column += 1) {
      mask[(y + row) * width + x + column] = 1;
    }
  }
}

describe("户型底图闭合区域识别", () => {
  it("识别被墙体围住的空白区域，并丢弃触碰边缘的外部背景", () => {
    const width = 120;
    const height = 100;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 40, 30);
    drawWallRect(mask, width, 60, 20, 40, 50);

    const regions = detectEnclosedRegions(mask, width, height, { seal: false });

    expect(regions).toHaveLength(2);
    expect(regions).toEqual(expect.arrayContaining([
      expect.objectContaining({ x: 11, y: 11, width: 38, height: 28 }),
      expect.objectContaining({ x: 61, y: 21, width: 38, height: 48 })
    ]));
  });

  it("膨胀封口能拯救只有 1 像素断口的房间", () => {
    const width = 80;
    const height = 60;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 40, 30);
    // 在顶边开一个 1 像素的断口，模拟抗锯齿/细线断裂。
    mask[10 * width + 30] = 0;

    expect(detectEnclosedRegions(mask, width, height, { seal: false })).toHaveLength(0);
    expect(detectEnclosedRegions(mask, width, height)).toHaveLength(1);
  });

  it("过滤掉过小的闭合区域", () => {
    const width = 100;
    const height = 100;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 6, 6);
    expect(detectEnclosedRegions(mask, width, height, { seal: false })).toHaveLength(0);
  });

  it("RGBA 转墙体掩码时透明像素按空白处理", () => {
    const width = 4;
    const height = 2;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    // 第一个像素改为不透明纯黑，第二个改为全透明。
    data[0] = 0;
    data[1] = 0;
    data[2] = 0;
    data[3] = 255;
    data[4] = 0;
    data[5] = 0;
    data[6] = 0;
    data[7] = 0;

    const mask = rgbaToWallMask(data, width, height);
    expect(mask[0]).toBe(1);
    expect(mask[1]).toBe(0);
    expect(mask.filter((value) => value === 1)).toHaveLength(1);
  });
});

describe("组合房间识别", () => {
  it("同一连通区域按行区间合并为一组矩形，而不是一个外接矩形", () => {
    const width = 120;
    const height = 100;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 80, 60);
    // 右下角填成实体墙，剩余空白是一个 L 形连通区域。
    fillWallRect(mask, width, 50, 30, 40, 39);

    const groups = detectEnclosedRegionGroups(mask, width, height, { seal: false });
    expect(groups).toHaveLength(1);
    const group = groups[0];
    expect(group.rects.length).toBe(2);
    expect(group.rects.reduce((sum, rect) => sum + rect.areaPixels, 0)).toBe(group.areaPixels);
    expect(group.rects).toEqual(expect.arrayContaining([
      expect.objectContaining({ x: 11, y: 11, width: 78, height: 19 }),
      expect.objectContaining({ x: 11, y: 30, width: 39, height: 39 })
    ]));
  });

  it("两个互不连通的房间各生成一组矩形", () => {
    const width = 120;
    const height = 100;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 40, 30);
    drawWallRect(mask, width, 60, 20, 40, 50);

    const groups = detectEnclosedRegionGroups(mask, width, height, { seal: false });
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.rects.length === 1)).toBe(true);
  });

  it("沿扫描线封闭门洞断口后，区域不会经断口与外部粘连", () => {
    const width = 120;
    const height = 80;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 10, 10, 80, 50);
    for (let x = 40; x < 46; x += 1) {
      mask[10 * width + x] = 0;
    }

    expect(detectEnclosedRegionGroups(mask, width, height, { seal: false })).toHaveLength(0);
    const sealed = detectEnclosedRegionGroups(mask, width, height, { sealGap: 8 });
    expect(sealed).toHaveLength(1);
    expect(sealed[0].rects.length).toBe(1);
  });

  it("区域过大时给出可能粘连的明确警告", () => {
    const width = 100;
    const height = 100;
    const mask = new Uint8Array(width * height);
    drawWallRect(mask, width, 2, 2, 96, 96);

    const groups = detectEnclosedRegionGroups(mask, width, height, { seal: false });
    expect(groups).toHaveLength(1);
    expect(groups[0].warnings.join("")).toContain("粘连");
  });
});

describe("底图像素坐标映射回画布", () => {
  it("按 preserveAspectRatio=meet 的留边与缩放换算", () => {
    const mapped = mapPixelRegionToCanvas(
      { x: 0, y: 0, width: 80, height: 60, areaPixels: 4800 },
      { width: 80, height: 60 },
      { x: 0, y: 0, width: 1000, height: 700 },
      { width: 1000, height: 700 }
    );

    expect(mapped).not.toBeNull();
    // 80×60 等比缩放到 1000×700：高度先受限，左右各留 33 像素黑边。
    expect(mapped?.x).toBe(33);
    expect(mapped?.y).toBe(0);
    expect(mapped?.width).toBe(933);
    expect(mapped?.height).toBe(700);
  });

  it("考虑底图偏移与缩放，并裁掉画布外部分", () => {
    const mapped = mapPixelRegionToCanvas(
      { x: 0, y: 0, width: 80, height: 60, areaPixels: 4800 },
      { width: 80, height: 60 },
      { x: 100, y: 0, width: 1000, height: 700 },
      { width: 1000, height: 700 }
    );

    // 底图右移 100 像素后，右半部分超出画布，映射结果被裁到 1000。
    expect(mapped?.x).toBe(133);
    expect(mapped?.width).toBe(867);
  });

  it("映射后过小的区域返回 null", () => {
    const mapped = mapPixelRegionToCanvas(
      { x: 0, y: 0, width: 1, height: 1, areaPixels: 1 },
      { width: 1000, height: 1000 },
      { x: 0, y: 0, width: 100, height: 100 },
      { width: 100, height: 100 }
    );
    expect(mapped).toBeNull();
  });
});
