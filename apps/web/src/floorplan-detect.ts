/**
 * 从 2D 户型底图中识别「被深色线条围住的空白区域」。
 *
 * 处理流程：
 *   1. RGBA 像素 → 灰度 → Otsu 自动阈值，深色像素视为墙体；
 *   2. 对墙体做一次 3×3 膨胀，封住抗锯齿或细线造成的 1 像素断口；
 *   3. 对空白像素做四连通标记，丢弃触碰图片边缘的区域（那是房间外部）；
 *   4. 按面积过滤后，用外接矩形近似每个房间。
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

export interface DetectRegionsOptions {
  /** 区域最小面积占整图比例，默认 0.4%。 */
  minAreaRatio?: number;
  /** 区域最大面积占整图比例，默认 92%。 */
  maxAreaRatio?: number;
  /** 区域外接矩形的最小边长（像素），默认按短边的 1.5% 且不少于 8。 */
  minSide?: number;
  /** 最多返回多少个房间，默认 24。 */
  maxRooms?: number;
  /** 是否先做一次 3×3 膨胀封口，默认 true。 */
  seal?: boolean;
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

/** 3×3 膨胀，用于封住 1 像素断口；图片边缘外按空白处理。 */
export function dilateWallMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (mask[index] === 1) {
        output[index] = 1;
        continue;
      }
      let wall = false;
      for (let ny = y - 1; ny <= y + 1 && !wall; ny += 1) {
        if (ny < 0 || ny >= height) {
          continue;
        }
        for (let nx = x - 1; nx <= x + 1; nx += 1) {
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

/** 识别闭合空白区域，返回按面积从大到小排序的外接矩形。 */
export function detectEnclosedRegions(
  wallMask: Uint8Array,
  width: number,
  height: number,
  options: DetectRegionsOptions = {}
): PixelRect[] {
  if (width <= 0 || height <= 0 || wallMask.length !== width * height) {
    return [];
  }
  const mask = options.seal === false ? wallMask : dilateWallMask(wallMask, width, height);
  const minAreaRatio = options.minAreaRatio ?? DEFAULT_MIN_AREA_RATIO;
  const maxAreaRatio = options.maxAreaRatio ?? DEFAULT_MAX_AREA_RATIO;
  const shortSide = Math.min(width, height);
  const minSide = options.minSide ?? Math.max(8, Math.round(shortSide * 0.015));
  const maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
  const totalPixels = width * height;
  const minArea = Math.max(1, Math.round(totalPixels * minAreaRatio));
  const maxArea = Math.round(totalPixels * maxAreaRatio);

  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const regions: PixelRect[] = [];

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
    regions.push({
      x: minX,
      y: minY,
      width: regionWidth,
      height: regionHeight,
      areaPixels: area
    });
  }

  regions.sort((a, b) => b.areaPixels - a.areaPixels);
  return regions.slice(0, maxRooms);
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
  canvas: { width: number; height: number }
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
  if (width < 8 || height < 8) {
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
