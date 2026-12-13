import { describe, expect, it } from "vitest";
import {
  buildSceneModel,
  wallEndExtensions,
  wallPanelsFor,
  wallPointAt,
  type SceneModel,
  type SceneWall
} from "../src/scene-model";
import { wallThicknessFor } from "../src/plan-render";
import {
  layoutWallsFor,
  migrateLayoutToWallGraph,
  pointOnWall,
  roomOutline,
  type LayoutOpening,
  type LayoutPoint,
  type LayoutRoom
} from "../../../packages/shared/src/index";

/**
 * 3D 户型墙体扫描。
 *
 * 六房户型里含 L 角、T 接、共享墙、斜切轮廓与门窗；一次性断言
 * 1. 每段墙都还有实体墙板（不会整段消失）；
 * 2. 墙体按真实墙高渲染，墙顶与墙高一致（没有剖切高度）；
 * 3. 转角与 T 接在节点周围闭合（没有缺口、也没有凸出的墙耳）；
 * 4. 互不相接的墙板投影不重叠（无穿模）；
 * 5. 墙体与房间地面轮廓对齐、厚度按 2D 规则、同一墙线不重复生成。
 */

const rooms: LayoutRoom[] = [
  { id: "living", name: "客餐厅", x: 100, y: 100, width: 320, height: 260 },
  { id: "master", name: "主卧", x: 420, y: 100, width: 260, height: 160 },
  { id: "second", name: "次卧", x: 420, y: 260, width: 260, height: 100 },
  { id: "kitchen", name: "厨房", x: 680, y: 100, width: 180, height: 160 },
  { id: "bath", name: "卫生间", x: 680, y: 260, width: 180, height: 100 },
  { id: "study", name: "书房", x: 100, y: 360, width: 320, height: 140 },
  {
    id: "balcony",
    name: "阳台",
    x: 680,
    y: 360,
    width: 180,
    height: 140,
    // L 形轮廓：制造凹角与 T 接。
    points: [
      { x: 680, y: 360 },
      { x: 860, y: 360 },
      { x: 860, y: 500 },
      { x: 780, y: 500 },
      { x: 780, y: 430 },
      { x: 680, y: 430 }
    ]
  }
];

const migrated = migrateLayoutToWallGraph(rooms);
const baseLayout = {
  width: 960,
  height: 620,
  calibration: { metersPerPixel: 0.02 },
  rooms: migrated.rooms,
  wallNodes: migrated.graph.nodes,
  walls: migrated.graph.walls,
  wallHeightM: 2.7,
  wallThicknessM: 0.12,
  devices: []
};

const wallList = layoutWallsFor(baseLayout);
const bottomWall = wallList.find((wall) => wall.a.y === 500 && wall.b.y === 500) ?? wallList[0];
const leftWall = wallList.find((wall) => wall.a.x === 100 && wall.b.x === 100) ?? wallList[0];

function opening(kind: "door" | "window", id: string, wall: typeof bottomWall, t: number): LayoutOpening {
  return {
    id,
    kind,
    wallId: wall.id,
    anchor: pointOnWall(wall, t),
    t,
    widthM: kind === "door" ? 0.9 : 1.4,
    heightM: kind === "door" ? 2.1 : 1.3,
    sillM: kind === "door" ? 0 : 0.9,
    hinge: "start",
    swing: "in",
    updatedAt: "2026-12-13T00:00:00.000Z"
  };
}

const layout = {
  ...baseLayout,
  openings: [
    opening("door", "door-main", leftWall, 0.35),
    opening("window", "window-living", bottomWall, 0.5)
  ]
};

const model: SceneModel = buildSceneModel(layout);
const nodeKey = (point: LayoutPoint): string => `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;

interface Footprint {
  wall: SceneWall;
  corners: LayoutPoint[];
  depth: number;
}

/** 墙板在平面上的投影（含端头收口），与两个渲染器使用同一份面板与收口数据。 */
function footprints(walls: readonly SceneWall[] = model.walls): Footprint[] {
  const extensions = wallEndExtensions(walls);
  const result: Footprint[] = [];
  for (const wall of walls) {
    const extension = extensions.get(wall.id)!;
    const half = wall.thickness / 2;
    for (const panel of wallPanelsFor(wall)) {
      const u0 = panel.u0 <= 0.5 ? panel.u0 - extension.start : panel.u0;
      const u1 = panel.u1 >= wall.length - 0.5 ? panel.u1 + extension.end : panel.u1;
      result.push({
        wall,
        depth: panel.z1,
        corners: [
          wallPointAt(wall, u0, -half),
          wallPointAt(wall, u1, -half),
          wallPointAt(wall, u1, half),
          wallPointAt(wall, u0, half)
        ]
      });
    }
  }
  return result;
}

function inside(point: LayoutPoint, corners: LayoutPoint[]): boolean {
  let positive = 0;
  let negative = 0;
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index];
    const b = corners[(index + 1) % corners.length];
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross > 1e-6) positive += 1;
    if (cross < -1e-6) negative += 1;
  }
  return positive === 0 || negative === 0;
}

interface NodeEntry {
  key: string;
  point: LayoutPoint;
  walls: SceneWall[];
}

function collectNodes(walls: readonly SceneWall[]): NodeEntry[] {
  const byKey = new Map<string, NodeEntry>();
  for (const wall of walls) {
    for (const point of [wall.a, wall.b]) {
      const key = nodeKey(point);
      const entry = byKey.get(key) ?? { key, point: { x: point.x, y: point.y }, walls: [] };
      if (!entry.walls.some((candidate) => candidate.id === wall.id)) {
        entry.walls.push(wall);
      }
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()];
}

const nodes = collectNodes(model.walls);

function signedArea(points: LayoutPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** 凸多边形裁剪（Sutherland–Hodgman），用于求两块墙板投影的重叠面积。 */
function clipPolygon(subject: LayoutPoint[], clip: LayoutPoint[]): LayoutPoint[] {
  const orientation = signedArea(clip) >= 0 ? 1 : -1;
  let output = subject;
  for (let index = 0; index < clip.length; index += 1) {
    const a = clip[index];
    const b = clip[(index + 1) % clip.length];
    const side = (point: LayoutPoint): number => (
      orientation * ((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x))
    );
    const input = output;
    output = [];
    for (let cursor = 0; cursor < input.length; cursor += 1) {
      const current = input[cursor];
      const previous = input[(cursor + input.length - 1) % input.length];
      const currentSide = side(current);
      const previousSide = side(previous);
      const crossing = (): LayoutPoint => {
        const t = previousSide / (previousSide - currentSide);
        return { x: previous.x + (current.x - previous.x) * t, y: previous.y + (current.y - previous.y) * t };
      };
      if (currentSide >= 0) {
        if (previousSide < 0) {
          output.push(crossing());
        }
        output.push(current);
      } else if (previousSide >= 0) {
        output.push(crossing());
      }
    }
    if (output.length === 0) {
      return [];
    }
  }
  return output;
}

function overlapArea(left: LayoutPoint[], right: LayoutPoint[]): number {
  const clipped = clipPolygon(left, right);
  return clipped.length < 3 ? 0 : Math.abs(signedArea(clipped));
}

function sharesNode(left: SceneWall, right: SceneWall): boolean {
  const leftKeys = new Set([nodeKey(left.a), nodeKey(left.b)]);
  return leftKeys.has(nodeKey(right.a)) || leftKeys.has(nodeKey(right.b));
}

describe("3D 户型墙体扫描（真实墙高）", () => {
  it("墙体几何来自共享墙图，厚度与 2D 规则一致", () => {
    expect(model.walls.map((wall) => wall.id).sort()).toEqual(wallList.map((wall) => wall.id).sort());
    expect(model.walls).toHaveLength(wallList.length);
    for (const wall of model.walls) {
      const exteriorPx = Math.max(3, 0.12 / 0.02);
      expect(wall.thickness).toBeCloseTo(wallThicknessFor(wall.kind, exteriorPx), 6);
    }
    // 每条墙线只生成一段墙，没有重叠的双墙（Z-fighting 的来源）。
    const lines = new Map<string, Array<{ t0: number; t1: number; id: string }>>();
    for (const wall of model.walls) {
      const length = wall.length || 1;
      let ux = (wall.b.x - wall.a.x) / length;
      let uy = (wall.b.y - wall.a.y) / length;
      if (ux < -1e-3 || (Math.abs(ux) <= 1e-3 && uy < 0)) {
        ux = -ux;
        uy = -uy;
      }
      const offset = ux * wall.a.y - uy * wall.a.x;
      const key = `${ux.toFixed(3)},${uy.toFixed(3)},${offset.toFixed(2)}`;
      const t0 = ux * wall.a.x + uy * wall.a.y;
      const t1 = ux * wall.b.x + uy * wall.b.y;
      const list = lines.get(key) ?? [];
      list.push({ t0: Math.min(t0, t1), t1: Math.max(t0, t1), id: wall.id });
      lines.set(key, list);
    }
    for (const list of lines.values()) {
      list.sort((left, right) => left.t0 - right.t0);
      for (let index = 1; index < list.length; index += 1) {
        expect(list[index].t0).toBeGreaterThanOrEqual(list[index - 1].t1 - 0.5);
      }
    }
  });

  it("墙体中线落在房间地面轮廓上", () => {
    const edges: Array<[LayoutPoint, LayoutPoint]> = [];
    for (const room of layout.rooms) {
      const outline = roomOutline(room);
      for (let index = 0; index < outline.length; index += 1) {
        edges.push([outline[index], outline[(index + 1) % outline.length]]);
      }
    }
    for (const wall of model.walls) {
      const mid = { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 };
      const onEdge = edges.some(([a, b]) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy) || 1;
        const distance = Math.abs((mid.x - a.x) * dy - (mid.y - a.y) * dx) / length;
        if (distance > 0.5) {
          return false;
        }
        const t = ((mid.x - a.x) * dx + (mid.y - a.y) * dy) / (length * length);
        return t >= -1e-6 && t <= 1 + 1e-6;
      });
      expect(onEdge, `${wall.id} 不在任何房间轮廓上`).toBe(true);
    }
  });

  it("墙段不消失、墙顶等于真实墙高、节点闭合、无穿模", () => {
    const failures: string[] = [];
    const extensionList = footprints();
    let visible = 0;

    // 1) 墙高恒为真实墙高，每段墙都还有实体墙板。
    for (const wall of model.walls) {
      if (Math.abs(wall.height - model.wallHeight) > 1e-6) {
        failures.push(`${wall.id} 墙高 ${wall.height.toFixed(2)} 应为 ${model.wallHeight.toFixed(2)}`);
      }
      const panels = wallPanelsFor(wall);
      const area = panels.reduce((sum, panel) => sum + (panel.u1 - panel.u0) * Math.max(panel.z1 - panel.z0, 0), 0);
      if (area <= 0.5) {
        failures.push(`${wall.id} 墙板消失`);
      } else {
        visible += 1;
      }
      for (const panel of panels) {
        if (panel.z1 > wall.height + 1e-6) {
          failures.push(`${wall.id} 墙板顶面 ${panel.z1.toFixed(2)} 超过墙高`);
        }
      }
      // 洞口上方的过梁墙板仍要顶到真实墙高，墙顶不会被洞口切断。
      if (!panels.some((panel) => Math.abs(panel.z1 - wall.height) < 1e-6)) {
        failures.push(`${wall.id} 没有顶到墙高的墙板`);
      }
    }
    expect(visible).toBe(model.walls.length);

    // 2) 端头收口：转角/T 接补到邻墙远侧面（不漏缝），共线续接不补（不出墙耳）。
    const extensions = wallEndExtensions(model.walls);
    for (const wall of model.walls) {
      const extension = extensions.get(wall.id)!;
      const direction = {
        x: (wall.b.x - wall.a.x) / (wall.length || 1),
        y: (wall.b.y - wall.a.y) / (wall.length || 1)
      };
      const reachAt = (point: LayoutPoint): { reach: number; collinear: boolean } => {
        let reach = 0;
        let collinear = false;
        for (const other of model.walls) {
          if (other.id === wall.id) {
            continue;
          }
          if (nodeKey(other.a) !== nodeKey(point) && nodeKey(other.b) !== nodeKey(point)) {
            continue;
          }
          const otherLength = other.length || 1;
          const cross = Math.abs(
            direction.x * ((other.b.y - other.a.y) / otherLength)
            - direction.y * ((other.b.x - other.a.x) / otherLength)
          );
          if (cross <= 0.05) {
            collinear = true;
          } else {
            reach = Math.max(reach, other.thickness / 2);
          }
        }
        return { reach, collinear };
      };
      for (const [point, value] of [[wall.a, extension.start], [wall.b, extension.end]] as const) {
        const { reach, collinear } = reachAt(point);
        if (collinear ? value > 1e-6 : value < reach - 1e-6) {
          failures.push(`${wall.id} 收口 ${value.toFixed(2)} 不符合邻墙 ${reach.toFixed(2)}`);
        }
      }
    }

    // 3) 节点闭合：节点周围「较薄墙厚」见方的区域必须被墙带覆盖，转角不留凹口。
    for (const node of nodes) {
      if (node.walls.length < 2) {
        continue;
      }
      const half = Math.min(...node.walls.map((wall) => wall.thickness / 2));
      for (let ix = 0; ix <= 4; ix += 1) {
        for (let iy = 0; iy <= 4; iy += 1) {
          const probe = {
            x: node.point.x - half + (half * 2 * ix) / 4,
            y: node.point.y - half + (half * 2 * iy) / 4
          };
          if (!extensionList.some((footprint) => inside(probe, footprint.corners))) {
            failures.push(`节点 ${node.key} 在 (${probe.x.toFixed(2)},${probe.y.toFixed(2)}) 有缺口`);
            ix = 99;
            break;
          }
        }
      }
    }

    // 4) 无穿模：互不相接的墙板投影不应重叠（相接墙在节点处按半墙厚收口）。
    for (let left = 0; left < extensionList.length; left += 1) {
      for (let right = left + 1; right < extensionList.length; right += 1) {
        const a = extensionList[left];
        const b = extensionList[right];
        if (a.wall.id === b.wall.id || sharesNode(a.wall, b.wall)) {
          continue;
        }
        const area = overlapArea(a.corners, b.corners);
        if (area > 0.5) {
          failures.push(`${a.wall.id} 与 ${b.wall.id} 穿模 ${area.toFixed(1)}px²`);
        }
      }
    }

    expect(failures.slice(0, 24).join("\n")).toBe("");
  });

  it("穿模检测自校准：同一墙板自重叠面积等于自身面积", () => {
    const extensionList = footprints();
    expect(extensionList.length).toBeGreaterThan(0);
    for (const footprint of extensionList.slice(0, 4)) {
      const area = Math.abs(signedArea(footprint.corners));
      expect(area).toBeGreaterThan(1);
      expect(overlapArea(footprint.corners, footprint.corners)).toBeCloseTo(area, 6);
    }
  });
});
