import type { SceneRoom } from "./scene-model";

/**
 * 程序化家具布局。
 *
 * 只按房间名推断原型（卧室/客厅/餐厅/厨房/卫生间/书房/其他），再用房间外接
 * 框把成套家具缩放进可用面积，输出画布坐标 + 米制尺寸的方块清单。
 * 纯函数，不依赖 three.js；WebGL 层负责把方块圆角化成家具。
 */

export type FurnitureArchetype = "bedroom" | "living" | "dining" | "kitchen" | "bath" | "study" | "other";

export type FurnitureMaterial = "wood" | "linen" | "fabric" | "ceramic" | "metal" | "rug" | "dark" | "green";

export interface FurniturePiece {
  key: string;
  roomId: string;
  material: FurnitureMaterial;
  /** 画布坐标（与设备落点同一坐标系）。 */
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  heightM: number;
  /** 离地高度，用于床垫、枕头这类叠放的部件。 */
  liftM: number;
  /** 绕 Y 轴弧度；当前全部按房间外接框摆放，保持 0。 */
  rotation: number;
  /** 圆角比例（0–0.5），小件家具给小值。 */
  round: number;
}

interface Draft {
  key: string;
  material: FurnitureMaterial;
  /** 相对房间中心的米制偏移，y 正方向为画布向下。 */
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  lift: number;
  round: number;
}

const ARCHETYPES: Array<{ pattern: RegExp; archetype: FurnitureArchetype }> = [
  { pattern: /厨/, archetype: "kitchen" },
  { pattern: /卫|浴|洗手/, archetype: "bath" },
  { pattern: /餐/, archetype: "dining" },
  { pattern: /卧|主卧|次卧|儿童房|老人房/, archetype: "bedroom" },
  { pattern: /客厅|起居|休闲/, archetype: "living" },
  { pattern: /书|工作|办公/, archetype: "study" }
];

/** 房间名 → 家具原型；识别不出时给普通的「其他」房间。 */
export function furnitureArchetypeFor(name: string): FurnitureArchetype {
  const text = name || "";
  for (const entry of ARCHETYPES) {
    if (entry.pattern.test(text)) {
      return entry.archetype;
    }
  }
  return "other";
}

/** 原型需要的理想开间与进深（米），不足时整体等比缩小。 */
const REQUIREMENTS: Record<FurnitureArchetype, { w: number; d: number }> = {
  bedroom: { w: 2.6, d: 3.0 },
  living: { w: 3.4, d: 3.2 },
  dining: { w: 2.4, d: 2.6 },
  kitchen: { w: 2.6, d: 2.4 },
  bath: { w: 2.0, d: 1.8 },
  study: { w: 2.2, d: 2.0 },
  other: { w: 1.2, d: 1.2 }
};

const WALL_GAP = 0.08;

function clampScale(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function bedroom(w: number, d: number, s: number): Draft[] {
  const bedW = 1.6 * s;
  const bedD = 2.0 * s;
  const bedH = 0.34 * s;
  const bedY = d / 2 - WALL_GAP - bedD / 2;
  const headY = bedY + bedD / 2;
  const drafts: Draft[] = [
    { key: "bed-frame", material: "wood", x: 0, y: bedY, w: bedW, d: bedD, h: bedH, lift: 0, round: 0.05 },
    { key: "bed-mattress", material: "linen", x: 0, y: bedY, w: bedW - 0.08, d: bedD - 0.1, h: 0.2 * s, lift: bedH, round: 0.08 },
    { key: "bed-pillow-a", material: "linen", x: -0.36 * s, y: headY - 0.32 * s, w: 0.6 * s, d: 0.34 * s, h: 0.12 * s, lift: bedH + 0.2 * s, round: 0.12 },
    { key: "bed-pillow-b", material: "linen", x: 0.36 * s, y: headY - 0.32 * s, w: 0.6 * s, d: 0.34 * s, h: 0.12 * s, lift: bedH + 0.2 * s, round: 0.12 },
    { key: "bed-blanket", material: "fabric", x: 0, y: bedY - bedD * 0.18, w: bedW - 0.1, d: bedD * 0.5, h: 0.06 * s, lift: bedH + 0.2 * s, round: 0.06 },
    { key: "nightstand-a", material: "wood", x: -(bedW / 2 + 0.26 * s), y: headY - 0.25 * s, w: 0.42 * s, d: 0.4 * s, h: 0.44 * s, lift: 0, round: 0.08 },
    { key: "nightstand-b", material: "wood", x: bedW / 2 + 0.26 * s, y: headY - 0.25 * s, w: 0.42 * s, d: 0.4 * s, h: 0.44 * s, lift: 0, round: 0.08 },
    { key: "bed-rug", material: "rug", x: 0, y: bedY - bedD * 0.22, w: bedW * 1.15, d: bedD * 0.5, h: 0.012, lift: 0, round: 0.02 }
  ];
  if (w >= 3.1 && d >= 3.2) {
    drafts.push({ key: "wardrobe", material: "dark", x: -w / 2 + WALL_GAP + 0.3 * s, y: 0, w: 0.6 * s, d: 1.6 * s, h: 1.9 * s, lift: 0, round: 0.05 });
  }
  return drafts;
}

function living(w: number, d: number, s: number): Draft[] {
  const sofaW = 2.2 * s;
  const sofaD = 0.95 * s;
  const sofaY = d / 2 - WALL_GAP - sofaD / 2;
  const rugY = sofaY - sofaD / 2 - 0.75 * s;
  const drafts: Draft[] = [
    { key: "sofa", material: "fabric", x: 0, y: sofaY, w: sofaW, d: sofaD, h: 0.72 * s, lift: 0, round: 0.12 },
    { key: "sofa-cushion", material: "linen", x: 0, y: sofaY + 0.04 * s, w: sofaW - 0.3 * s, d: sofaD - 0.24 * s, h: 0.12 * s, lift: 0.42 * s, round: 0.1 },
    { key: "rug", material: "rug", x: 0, y: rugY, w: 2.6 * s, d: 1.7 * s, h: 0.012, lift: 0, round: 0.02 },
    { key: "coffee-table", material: "wood", x: 0, y: rugY, w: 1.2 * s, d: 0.62 * s, h: 0.38 * s, lift: 0, round: 0.06 },
    { key: "tv-cabinet", material: "dark", x: 0, y: -d / 2 + WALL_GAP + 0.2 * s, w: 1.8 * s, d: 0.4 * s, h: 0.45 * s, lift: 0, round: 0.05 },
    { key: "tv", material: "dark", x: 0, y: -d / 2 + WALL_GAP + 0.12 * s, w: 1.2 * s, d: 0.06 * s, h: 0.68 * s, lift: 0.45 * s, round: 0.02 },
    { key: "plant", material: "green", x: w / 2 - 0.45 * s, y: -d / 2 + WALL_GAP + 0.45 * s, w: 0.44 * s, d: 0.44 * s, h: 1.0 * s, lift: 0, round: 0.2 }
  ];
  if (w >= 3.6) {
    drafts.push({ key: "armchair", material: "fabric", x: -w / 2 + 0.6 * s, y: rugY, w: 0.85 * s, d: 0.85 * s, h: 0.68 * s, lift: 0, round: 0.12 });
  }
  return drafts;
}

function dining(w: number, d: number, s: number): Draft[] {
  const drafts: Draft[] = [
    { key: "dining-table", material: "wood", x: 0, y: 0, w: 1.5 * s, d: 0.9 * s, h: 0.75 * s, lift: 0, round: 0.05 }
  ];
  const chairX = 0.55 * s;
  const chairY = 0.78 * s;
  for (const [suffix, x, y] of [
    ["a", -chairX, 0],
    ["b", chairX, 0],
    ["c", 0, -chairY],
    ["d", 0, chairY]
  ] as const) {
    drafts.push({ key: `dining-chair-${suffix}`, material: "fabric", x, y, w: 0.45 * s, d: 0.45 * s, h: 0.86 * s, lift: 0, round: 0.1 });
  }
  if (d >= 2.7) {
    drafts.push({ key: "sideboard", material: "wood", x: 0, y: -d / 2 + WALL_GAP + 0.2 * s, w: 1.3 * s, d: 0.4 * s, h: 0.8 * s, lift: 0, round: 0.05 });
  }
  void w;
  return drafts;
}

function kitchen(w: number, d: number, s: number): Draft[] {
  const backY = -d / 2 + WALL_GAP + 0.31 * s;
  const drafts: Draft[] = [
    { key: "counter-back", material: "ceramic", x: 0, y: backY, w: 2.2 * s, d: 0.62 * s, h: 0.9 * s, lift: 0, round: 0.04 },
    { key: "counter-upper", material: "wood", x: 0, y: -d / 2 + WALL_GAP + 0.18 * s, w: 2.2 * s, d: 0.36 * s, h: 0.62 * s, lift: 1.42 * s, round: 0.04 },
    { key: "fridge", material: "metal", x: w / 2 - 0.45 * s, y: -d / 2 + WALL_GAP + 0.45 * s, w: 0.7 * s, d: 0.7 * s, h: 1.85 * s, lift: 0, round: 0.06 }
  ];
  if (w >= 2.6 && d >= 2.2) {
    drafts.push({ key: "counter-side", material: "ceramic", x: -w / 2 + WALL_GAP + 0.31 * s, y: backY + 1.1 * s, w: 0.62 * s, d: 1.3 * s, h: 0.9 * s, lift: 0, round: 0.04 });
  }
  return drafts;
}

function bath(w: number, d: number, s: number): Draft[] {
  const drafts: Draft[] = [
    { key: "toilet", material: "ceramic", x: -w / 2 + 0.42 * s, y: d / 2 - WALL_GAP - 0.35 * s, w: 0.42 * s, d: 0.62 * s, h: 0.42 * s, lift: 0, round: 0.18 },
    { key: "basin", material: "ceramic", x: w / 2 - 0.45 * s, y: d / 2 - WALL_GAP - 0.3 * s, w: 0.68 * s, d: 0.44 * s, h: 0.82 * s, lift: 0, round: 0.08 }
  ];
  if (d >= 2.2) {
    drafts.push({ key: "bathtub", material: "ceramic", x: 0, y: -d / 2 + WALL_GAP + 0.4 * s, w: 1.5 * s, d: 0.74 * s, h: 0.52 * s, lift: 0, round: 0.16 });
  }
  return drafts;
}

function study(w: number, d: number, s: number): Draft[] {
  const drafts: Draft[] = [
    { key: "desk", material: "wood", x: 0, y: -d / 2 + WALL_GAP + 0.32 * s, w: 1.3 * s, d: 0.62 * s, h: 0.75 * s, lift: 0, round: 0.05 },
    { key: "desk-chair", material: "fabric", x: 0, y: -d / 2 + WALL_GAP + 1.0 * s, w: 0.5 * s, d: 0.5 * s, h: 0.88 * s, lift: 0, round: 0.14 }
  ];
  if (w >= 2.2) {
    drafts.push({ key: "shelf", material: "dark", x: -w / 2 + WALL_GAP + 0.18 * s, y: d / 2 - 0.9 * s, w: 0.36 * s, d: 0.9 * s, h: 1.8 * s, lift: 0, round: 0.04 });
  }
  return drafts;
}

function other(w: number, d: number, s: number): Draft[] {
  const drafts: Draft[] = [
    { key: "plant", material: "green", x: w / 2 - 0.4 * s, y: -d / 2 + WALL_GAP + 0.4 * s, w: 0.42 * s, d: 0.42 * s, h: 1.0 * s, lift: 0, round: 0.2 }
  ];
  if (w >= 2.0) {
    drafts.push({ key: "sideboard", material: "wood", x: 0, y: -d / 2 + WALL_GAP + 0.2 * s, w: 1.2 * s, d: 0.4 * s, h: 0.75 * s, lift: 0, round: 0.05 });
  }
  return drafts;
}

const BUILDERS: Record<FurnitureArchetype, (w: number, d: number, s: number) => Draft[]> = {
  bedroom,
  living,
  dining,
  kitchen,
  bath,
  study,
  other
};

interface RoomBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function roomBox(room: SceneRoom): RoomBox | null {
  if (room.outline.length < 3) {
    return null;
  }
  const box: RoomBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const point of room.outline) {
    box.minX = Math.min(box.minX, point.x);
    box.minY = Math.min(box.minY, point.y);
    box.maxX = Math.max(box.maxX, point.x);
    box.maxY = Math.max(box.maxY, point.y);
  }
  if (!(box.maxX - box.minX > 0) || !(box.maxY - box.minY > 0)) {
    return null;
  }
  return box;
}

/**
 * 为每个房间生成成套家具。
 *
 * 房间小于原型需要的最小面积时按比例缩小，缩到 0.55 倍仍放不下就放弃该房间，
 * 宁可不摆家具也不要把家具塞出墙外。
 */
export function buildFurniture(rooms: readonly SceneRoom[], metersPerPixel: number | null): FurniturePiece[] {
  if (!metersPerPixel || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
    return [];
  }
  const pieces: FurniturePiece[] = [];
  for (const room of rooms) {
    const box = roomBox(room);
    if (!box) {
      continue;
    }
    const widthM = (box.maxX - box.minX) * metersPerPixel;
    const depthM = (box.maxY - box.minY) * metersPerPixel;
    if (widthM < 1.1 || depthM < 1.1) {
      continue;
    }
    const archetype = furnitureArchetypeFor(room.name);
    const requirement = REQUIREMENTS[archetype];
    const scale = clampScale(
      Math.min((widthM - 0.3) / requirement.w, (depthM - 0.3) / requirement.d),
      0,
      1
    );
    if (scale < 0.55) {
      continue;
    }
    const centerX = (box.minX + box.maxX) / 2;
    const centerY = (box.minY + box.maxY) / 2;
    for (const draft of BUILDERS[archetype](widthM, depthM, scale)) {
      pieces.push({
        key: `${room.id}:${draft.key}`,
        roomId: room.id,
        material: draft.material,
        x: centerX + draft.x / metersPerPixel,
        y: centerY + draft.y / metersPerPixel,
        widthM: draft.w,
        depthM: draft.d,
        heightM: draft.h,
        liftM: draft.lift,
        rotation: 0,
        round: draft.round
      });
    }
  }
  return pieces;
}
