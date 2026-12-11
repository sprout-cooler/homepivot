/**
 * 从 2D 户型底图中识别「被深色线条围住的空白区域」。
 *
 * 处理流程：
 *   1. RGBA 像素 → 灰度 → Otsu 自动阈值，深色像素视为墙体；
 *   2. 沿水平/垂直扫描线封闭短门洞断口，再做 3×3 膨胀封住抗锯齿断口；
 *   3. 对空白像素做四连通标记，丢弃触碰图片边缘的区域（那是房间外部）；
 *   4. 每个连通区域按「每行连续区间」合并成一组矩形，作为组合房间，而不是外接矩形。
 *
 * 这是线稿底图上的轮廓近似，不会识别家具、文字或精确多边形。
 * 拍照、低对比扫描件、门洞断口较大的图识别率有限，结果需要人工拖动/缩放/删除修正。
 */

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
  areaPixels: number;
}

/** 一个连通区域的组合矩形；外接框字段用于过滤和兼容旧调用。 */
export interface PixelRegion extends PixelRect {
  rects: PixelRect[];
  warnings: string[];
}

export interface DetectRegionsOptions {
  /** 区域最小面积占整图比例，默认 0.4%。 */
  minAreaRatio?: number;
  /** 区域最大面积占整图比例，默认 92%。 */
  maxAreaRatio?: number;
  /** 区域外接矩形的最小边长（像素），默认按短边的 1.5% 且不少于 8。 */
  minSide?: number;
  /** 最多返回多少个房间，默认 24。 */
  maxRooms?: number;
  /** 是否先做门洞断口封口与膨胀，默认 true。 */
  seal?: boolean;
  /** 门洞断口最大像素宽度；默认按短边 1.5% 计算，设为 0 关闭。 */
  sealGap?: number;
}

const DEFAULT_MIN_AREA_RATIO = 0.004;
const DEFAULT_MAX_AREA_RATIO = 0.92;
const DEFAULT_MAX_ROOMS = 24;

/** 把 RGBA 像素转为二进制墙体掩码：1 表示墙体/深色线条，0 表示空白。 */
export function rgbaToWallMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  threshold?: number
): Uint8Array {
  const length = width * height;
  const gray = new Uint8ClampedArray(length);
  for (let i = 0; i < length; i += 1) {
    const offset = i * 4;
    const alpha = data[offset + 3];
    if (alpha < 32) {
      // 透明区域按空白处理，避免把透明 PNG 当成纯黑墙体。
      gray[i] = 255;
      continue;
    }
    gray[i] = Math.round(0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2]);
  }
  const cut = threshold ?? otsuThreshold(gray);
  const mask = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    mask[i] = gray[i] <= cut ? 1 : 0;
  }
  return mask;
}

/** Otsu 类间方差最大化的阈值。灰度接近单一值时返回 0。 */
export function otsuThreshold(gray: ArrayLike<number>): number {
  const histogram = new Array<number>(256).fill(0);
  for (let i = 0; i < gray.length; i += 1) {
    histogram[Math.min(255, Math.max(0, Math.round(gray[i])))] += 1;
  }
  const total = gray.length;
  if (total === 0) {
    return 0;
  }
  let sum = 0;
  for (let value = 0; value < 256; value += 1) {
    sum += value * histogram[value];
  }
  let sumBackground = 0;
  let weightBackground = 0;
  let bestThreshold = 0;
  let bestVariance = 0;
  for (let value = 0; value < 256; value += 1) {
    weightBackground += histogram[value];
    if (weightBackground === 0) {
      continue;
    }
    const weightForeground = total - weightBackground;
    if (weightForeground === 0) {
      break;
    }
    sumBackground += value * histogram[value];
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      bestThreshold = value;
    }
  }
  return bestThreshold;
}

/** 方形核膨胀，默认 3×3；图片边缘外按空白处理。 */
export function dilateWallMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius = 1
): Uint8Array {
  if (radius <= 0) {
    return mask.slice();
  }
  const output = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (mask[index] === 1) {
        output[index] = 1;
        continue;
      }
      let wall = false;
      for (let ny = y - radius; ny <= y + radius && !wall; ny += 1) {
        if (ny < 0 || ny >= height) {
          continue;
        }
        for (let nx = x - radius; nx <= x + radius; nx += 1) {
          if (nx < 0 || nx >= width) {
            continue;
          }
          if (mask[ny * width + nx] === 1) {
            wall = true;
            break;
          }
        }
      }
      output[index] = wall ? 1 : 0;
    }
  }
  return output;
}

/**
 * 封闭墙线上的短断口：同一行/列中两个墙体像素之间、距离不超过 maxGap 的空白填成墙体。
 * 只处理轴对齐短断口，不会像大核膨胀那样整体压缩房间。
 */
export function sealWallGaps(
  mask: Uint8Array,
  width: number,
  height: number,
  maxGap: number
): Uint8Array {
  if (maxGap <= 0) {
    return mask.slice();
  }
  const output = mask.slice();

  for (let y = 0; y < height; y += 1) {
    let lastWall = -1;
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x] !== 1) {
        continue;
      }
      if (lastWall >= 0 && x - lastWall - 1 > 0 && x - lastWall - 1 <= maxGap) {
        for (let fill = lastWall + 1; fill < x; fill += 1) {
          output[y * width + fill] = 1;
        }
      }
      lastWall = x;
    }
  }

  for (let x = 0; x < width; x += 1) {
    let lastWall = -1;
    for (let y = 0; y < height; y += 1) {
      if (output[y * width + x] !== 1) {
        continue;
      }
      if (lastWall >= 0 && y - lastWall - 1 > 0 && y - lastWall - 1 <= maxGap) {
        for (let fill = lastWall + 1; fill < y; fill += 1) {
          output[fill * width + x] = 1;
        }
      }
      lastWall = y;
    }
  }

  return output;
}

function mergeAdjacentRectangles(input: PixelRect[]): PixelRect[] {
  const rects = input.slice();
  let merged = true;
  while (merged) {
    merged = false;
    for (let first = 0; first < rects.length && !merged; first += 1) {
      for (let second = first + 1; second < rects.length; second += 1) {
        const a = rects[first];
        const b = rects[second];
        let combined: PixelRect | null = null;
        if (a.x === b.x && a.width === b.width && a.y + a.height === b.y) {
          combined = { ...a, height: a.height + b.height };
        } else if (a.x === b.x && a.width === b.width && b.y + b.height === a.y) {
          combined = { ...b, height: a.height + b.height };
        } else if (a.y === b.y && a.height === b.height && a.x + a.width === b.x) {
          combined = { ...a, width: a.width + b.width };
        } else if (a.y === b.y && a.height === b.height && b.x + b.width === a.x) {
          combined = { ...b, width: a.width + b.width };
        }
        if (combined) {
          combined.areaPixels = combined.width * combined.height;
          rects[first] = combined;
          rects.splice(second, 1);
          merged = true;
          break;
        }
      }
    }
  }
  return rects.sort((a, b) => (a.y - b.y) || (a.x - b.x));
}

function buildRowRectangles(
  rowXs: Map<number, number[]>,
  minY: number,
  maxY: number
): PixelRect[] {
  interface OpenRect {
    x: number;
    width: number;
    startY: number;
    lastY: number;
  }
  let active = new Map<string, OpenRect>();
  const completed: PixelRect[] = [];
  const finalize = (rect: OpenRect): void => {
    const height = rect.lastY - rect.startY + 1;
    completed.push({
      x: rect.x,
      y: rect.startY,
      width: rect.width,
      height,
      areaPixels: rect.width * height
    });
  };

  for (let y = minY; y <= maxY; y += 1) {
    const xs = (rowXs.get(y) ?? []).slice().sort((a, b) => a - b);
    const runs: Array<{ x: number; width: number }> = [];
    let runStart = -1;
    let runEnd = -1;
    for (const x of xs) {
      if (runStart < 0) {
        runStart = x;
        runEnd = x;
      } else if (x === runEnd + 1) {
        runEnd = x;
      } else {
        runs.push({ x: runStart, width: runEnd - runStart + 1 });
        runStart = x;
        runEnd = x;
      }
    }
    if (runStart >= 0) {
      runs.push({ x: runStart, width: runEnd - runStart + 1 });
    }

    const current = new Map<string, OpenRect>();
    for (const run of runs) {
      const key = `${run.x}:${run.width}`;
      const existing = active.get(key);
      if (existing && existing.lastY === y - 1) {
        existing.lastY = y;
        current.set(key, existing);
      } else {
        if (existing) {
          finalize(existing);
        }
        current.set(key, { x: run.x, width: run.width, startY: y, lastY: y });
      }
    }
    for (const [key, rect] of active) {
      if (!current.has(key)) {
        finalize(rect);
      }
    }
    active = current;
  }
  for (const rect of active.values()) {
    finalize(rect);
  }
  return mergeAdjacentRectangles(completed);
}

/** 识别闭合空白区域，返回每个连通区域的组合矩形与外接框。 */
export function detectEnclosedRegionGroups(
  wallMask: Uint8Array,
  width: number,
  height: number,
  options: DetectRegionsOptions = {}
): PixelRegion[] {
  if (width <= 0 || height <= 0 || wallMask.length !== width * height) {
    return [];
  }
  const shortSide = Math.min(width, height);
  const maxGap = options.sealGap ?? Math.max(2, Math.round(shortSide * 0.015));
  let mask = wallMask;
  if (options.seal !== false) {
    mask = sealWallGaps(wallMask, width, height, maxGap);
    mask = dilateWallMask(mask, width, height, 1);
  }
  const minAreaRatio = options.minAreaRatio ?? DEFAULT_MIN_AREA_RATIO;
  const maxAreaRatio = options.maxAreaRatio ?? DEFAULT_MAX_AREA_RATIO;
  const minSide = options.minSide ?? Math.max(8, Math.round(shortSide * 0.015));
  const maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
  const totalPixels = width * height;
  const minArea = Math.max(1, Math.round(totalPixels * minAreaRatio));
  const maxArea = Math.round(totalPixels * maxAreaRatio);

  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const regions: PixelRegion[] = [];

  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] === 1 || visited[start] === 1) {
      continue;
    }
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let touchesBorder = false;

    while (head < tail) {
      const index = queue[head++];
      const y = Math.floor(index / width);
      const x = index - y * width;
      area += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        touchesBorder = true;
      }
      if (x > 0) {
        const next = index - 1;
        if (mask[next] === 0 && visited[next] === 0) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      if (x < width - 1) {
        const next = index + 1;
        if (mask[next] === 0 && visited[next] === 0) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      if (y > 0) {
        const next = index - width;
        if (mask[next] === 0 && visited[next] === 0) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      if (y < height - 1) {
        const next = index + width;
        if (mask[next] === 0 && visited[next] === 0) {
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }

    if (touchesBorder) {
      continue;
    }
    const regionWidth = maxX - minX + 1;
    const regionHeight = maxY - minY + 1;
    if (area < minArea || area > maxArea) {
      continue;
    }
    if (regionWidth < minSide || regionHeight < minSide) {
      continue;
    }

    const rowXs = new Map<number, number[]>();
    for (let index = 0; index < tail; index += 1) {
      const pixel = queue[index];
      const y = Math.floor(pixel / width);
      const x = pixel - y * width;
      const list = rowXs.get(y);
      if (list) {
        list.push(x);
      } else {
        rowXs.set(y, [x]);
      }
    }
    const rects = buildRowRectangles(rowXs, minY, maxY);
    const warnings: string[] = [];
    if (regionWidth > width * 0.7 && regionHeight > height * 0.7 && area > totalPixels * 0.3) {
      warnings.push("区域覆盖大部分底图，可能经门洞与相邻房间粘连，请检查墙体断口");
    }
    if (rects.length > 24) {
      warnings.push("区域边界碎块较多，可能受噪点影响，建议放大底图后重试");
    }
    regions.push({
      x: minX,
      y: minY,
      width: regionWidth,
      height: regionHeight,
      areaPixels: area,
      rects,
      warnings
    });
  }

  regions.sort((a, b) => b.areaPixels - a.areaPixels);
  return regions.slice(0, maxRooms);
}

/** 兼容旧调用：只返回每个连通区域的外接矩形。 */
export function detectEnclosedRegions(
  wallMask: Uint8Array,
  width: number,
  height: number,
  options: DetectRegionsOptions = {}
): PixelRect[] {
  return detectEnclosedRegionGroups(wallMask, width, height, options).map((region) => ({
    x: region.x,
    y: region.y,
    width: region.width,
    height: region.height,
    areaPixels: region.areaPixels
  }));
}

export interface ImageDisplay {
  /** 底图左上角在画布中的偏移。 */
  x: number;
  y: number;
  /** 底图元素在画布中的宽高（已乘 imageScale）。 */
  width: number;
  height: number;
}

/**
 * 把底图像素坐标映射回画布坐标。
 *
 * SVG `<image>` 使用 preserveAspectRatio="xMidYMid meet"：
 * 底图会等比缩放并居中留黑边，这里按同样的几何关系换算。
 * 返回 null 表示映射后小到不值得作为一个房间。
 */
export function mapPixelRegionToCanvas(
  region: PixelRect,
  imageSize: { width: number; height: number },
  display: ImageDisplay,
  canvas: { width: number; height: number },
  options: { minSide?: number } = {}
): PixelRect | null {
  if (imageSize.width <= 0 || imageSize.height <= 0 || display.width <= 0 || display.height <= 0) {
    return null;
  }
  const scale = Math.min(display.width / imageSize.width, display.height / imageSize.height);
  const renderedWidth = imageSize.width * scale;
  const renderedHeight = imageSize.height * scale;
  const offsetX = display.x + (display.width - renderedWidth) / 2;
  const offsetY = display.y + (display.height - renderedHeight) / 2;

  const left = Math.max(0, Math.min(canvas.width, offsetX + region.x * scale));
  const top = Math.max(0, Math.min(canvas.height, offsetY + region.y * scale));
  const right = Math.max(0, Math.min(canvas.width, offsetX + (region.x + region.width) * scale));
  const bottom = Math.max(0, Math.min(canvas.height, offsetY + (region.y + region.height) * scale));
  const width = Math.round(right - left);
  const height = Math.round(bottom - top);
  const minSide = options.minSide ?? 8;
  if (width < minSide || height < minSide) {
    return null;
  }
  return {
    x: Math.round(left),
    y: Math.round(top),
    width,
    height,
    areaPixels: region.areaPixels
  };
}
