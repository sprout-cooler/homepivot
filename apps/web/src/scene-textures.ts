import * as THREE from "three";

/**
 * 程序化地面材质。
 *
 * 木地板与瓷砖都用 canvas 现画，按世界米制平铺（一块贴图 = 2.4m），
 * 因此不同大小的房间纹理密度一致；不引入任何外部贴图资源。
 */

export type FloorKind = "wood" | "tile";

/** 一张贴图覆盖的世界尺寸（米）。 */
export const FLOOR_TILE_METERS = 2.4;

interface FloorPalette {
  base: string;
  plank: string;
  grain: string;
  seam: string;
}

const WOOD_DARK: FloorPalette = {
  base: "#584330",
  plank: "#634a36",
  grain: "#3d2c20",
  seam: "#2b1f16"
};

const WOOD_LIGHT: FloorPalette = {
  base: "#ab7c50",
  plank: "#b6865b",
  grain: "#8e6540",
  seam: "#755231"
};

const TILE_DARK: FloorPalette = {
  base: "#3a4459",
  plank: "#404b62",
  grain: "#2d3648",
  seam: "#252d3d"
};

const TILE_LIGHT: FloorPalette = {
  base: "#dcd5c7",
  plank: "#e0dacd",
  grain: "#cec6b6",
  seam: "#b8ae9c"
};

function paletteFor(kind: FloorKind, theme: "dark" | "light"): FloorPalette {
  if (kind === "wood") {
    return theme === "light" ? WOOD_LIGHT : WOOD_DARK;
  }
  return theme === "light" ? TILE_LIGHT : TILE_DARK;
}

/** 固定种子的伪随机，保证同一主题每次生成的纹理一致，便于截图比对。 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function drawWood(context: CanvasRenderingContext2D, palette: FloorPalette, size: number): void {
  const random = seededRandom(7);
  const planks = 6;
  const plankWidth = size / planks;
  context.fillStyle = palette.base;
  context.fillRect(0, 0, size, size);
  for (let index = 0; index < planks; index += 1) {
    const x = index * plankWidth;
    const shade = 0.9 + random() * 0.2;
    context.fillStyle = shadeColor(random() > 0.5 ? palette.plank : palette.base, shade);
    context.fillRect(x, 0, plankWidth - 1, size);
    // 木纹：沿板长方向的细线，密度随机。
    context.strokeStyle = palette.grain;
    context.globalAlpha = 0.35;
    context.lineWidth = 1;
    const lines = 4 + Math.floor(random() * 4);
    for (let line = 0; line < lines; line += 1) {
      const offset = x + 6 + random() * (plankWidth - 12);
      context.beginPath();
      context.moveTo(offset, 0);
      const wave = 4 + random() * 10;
      for (let y = 0; y <= size; y += 24) {
        context.lineTo(offset + Math.sin((y / size) * Math.PI * 2 + index) * wave, y);
      }
      context.stroke();
    }
    context.globalAlpha = 1;
    context.fillStyle = palette.seam;
    context.fillRect(x, 0, 2, size);
  }
  // 横向板缝，让长板不至于贯穿整个贴图。
  context.fillStyle = palette.seam;
  for (let index = 0; index < planks; index += 1) {
    const y = ((index * 0.37 + 0.13) % 1) * size;
    context.fillRect(index * plankWidth, y, plankWidth, 2);
  }
}

function drawTile(context: CanvasRenderingContext2D, palette: FloorPalette, size: number): void {
  const random = seededRandom(11);
  const cells = 4;
  const cell = size / cells;
  context.fillStyle = palette.seam;
  context.fillRect(0, 0, size, size);
  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const shade = 0.96 + random() * 0.08;
      context.fillStyle = shadeColor(random() > 0.5 ? palette.base : palette.plank, shade);
      context.fillRect(column * cell + 2, row * cell + 2, cell - 4, cell - 4);
      context.strokeStyle = palette.grain;
      context.globalAlpha = 0.12;
      context.strokeRect(column * cell + 3, row * cell + 3, cell - 6, cell - 6);
      context.globalAlpha = 1;
    }
  }
}

function shadeColor(hex: string, factor: number): string {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  const red = Math.min(255, Math.max(0, Math.round(((value >> 16) & 255) * factor)));
  const green = Math.min(255, Math.max(0, Math.round(((value >> 8) & 255) * factor)));
  const blue = Math.min(255, Math.max(0, Math.round((value & 255) * factor)));
  return `rgb(${red}, ${green}, ${blue})`;
}

const cache = new Map<string, THREE.CanvasTexture>();

/** 场景背景：中心略亮的径向渐变，让娃娃屋像浮在夜里而不是贴在一块纯色上。 */
export function makeBackgroundTexture(theme: "dark" | "light"): THREE.CanvasTexture {
  const key = `background:${theme}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const inner = theme === "light" ? "#f2ebdd" : "#141d33";
    const outer = theme === "light" ? "#d6cbb7" : "#05070d";
    const gradient = context.createRadialGradient(size / 2, size * 0.42, size * 0.08, size / 2, size * 0.42, size * 0.72);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(1, outer);
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.persistent = true;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}

/** 家具落点的软阴影贴图，代替逐件渲染的接触阴影。 */
export function makeContactShadowTexture(): THREE.CanvasTexture {
  const key = "contact-shadow";
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(0, 0, 0, 0.62)");
    gradient.addColorStop(0.55, "rgba(0, 0, 0, 0.22)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.userData.persistent = true;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}

/** 生成可平铺的地面贴图；同一主题+材质共用一张，避免重复上传显存。 */
export function makeFloorTexture(kind: FloorKind, theme: "dark" | "light"): THREE.CanvasTexture {
  const key = `${kind}:${theme}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const palette = paletteFor(kind, theme);
    if (kind === "wood") {
      drawWood(context, palette, size);
    } else {
      drawTile(context, palette, size);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.repeat.set(1 / FLOOR_TILE_METERS, 1 / FLOOR_TILE_METERS);
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}
