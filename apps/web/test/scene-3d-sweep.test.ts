import { describe, expect, it } from "vitest";
import {
  buildSceneModel,
  wallEndExtensions,
  wallPanelsFor,
  wallPointAt,
  wallTopHeights,
  type SceneModel,
  type SceneWall,
  type WallTop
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
 * 3D 户型 0°–360°（每 5°）剖切扫描。
 *
 * 六房户型里含 L 角、T 接、共享墙、斜切轮廓与门窗；逐角度断言
 * 1. 每段墙都还有实体墙板（不会整段消失）；
 * 2. 同一墙线上的墙段在共享节点处顶面等高（没有半截台阶）；
 * 3. 转角与 T 接在节点周围闭合（没有缺口、也没有凸出的墙耳）；
 * 4. 相邻 5° 之间高度变化连续（不会整段突跳）；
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

const model: SceneModel = buildSceneModel(layout, { cutaway: true });
const nodeKey = (point: LayoutPoint): string => `${Math.round(point.x * 2)},${Math.round(point.y * 2)}`;

function topsAt(degrees: number): Map<string, WallTop> {
  const radian = (degrees * Math.PI) / 180;
  return wallTopHeights(
    model.walls,
    { ...model.cutaway, cameraDir: { x: Math.sin(radian), y: Math.cos(radian) } },
    model.bounds
  );
}

interface Footprint {
  wall: SceneWall;
  corners: LayoutPoint[];
  depth: number;
}

/** 墙板在平面上的投影（含端头收口），与两个渲染器使用同一份面板与收口数据。 */
function footprintsAt(
  tops: Map<string, WallTop>,
  walls: readonly SceneWall[] = model.walls
): Footprint[] {
  const extensions = wallEndExtensions(walls);
  const result: Footprint[] = [];
  for (const wall of walls) {
    const top = tops.get(wall.id)!;
    const extension = extensions.get(wall.id)!;
    const half = wall.thickness / 2;
    for (const panel of wallPanelsFor(wall, top)) {
      const u0 = panel.u0 <= 0.5 ? panel.u0 - extension.start : panel.u0;
      const u1 = panel.u1 >= wall.length - 0.5 ? panel.u1 + extension.end : panel.u1;
      result.push({
        wall,
        depth: Math.min(panel.z1, panel.z1End ?? panel.z1),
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

describe("3D 户型剖切扫描（0°–360°，每 5°）", () => {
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
        // 投影落在线段内（而不是延长线上）。
        const t = ((mid.x - a.x) * dx + (mid.y - a.y) * dy) / (length * length);
        return t >= -1e-6 && t <= 1 + 1e-6;
      });
      expect(onEdge, `${wall.id} 不在任何房间轮廓上`).toBe(true);
    }
  });

  it("逐角度：墙段不整段消失，节点闭合，墙线无台阶", () => {
    const failures: string[] = [];
    const failingAngles = new Set<number>();
    const limit = model.cutaway.interiorHeight;
    let visibleWalls = -1;

    for (let degrees = 0; degrees < 360; degrees += 5) {
      const tops = topsAt(degrees);
      const footprints = footprintsAt(tops);

      // 1) 每段墙都还有实体（面积 > 0），可见墙段数恒定。
      let visible = 0;
      const radian = (degrees * Math.PI) / 180;
      const cameraDir = { x: Math.sin(radian), y: Math.cos(radian) };
      for (const wall of model.walls) {
        const panels = wallPanelsFor(wall, tops.get(wall.id)!);
        const area = panels.reduce((sum, panel) => (
          sum + (panel.u1 - panel.u0) * Math.max(
            Math.min(panel.z1, panel.z1End ?? panel.z1) - panel.z0,
            0
          )
        ), 0);
        if (area <= 0.5) {
          failures.push(`${degrees}° ${wall.id} 墙板消失`);
          failingAngles.add(degrees);
        } else {
          visible += 1;
        }
        // 侧墙与背墙不允许被削成矮墙：只有正面朝向相机的墙才参与剖切。
        const top = tops.get(wall.id)!;
        const facing = wall.normal.x * cameraDir.x + wall.normal.y * cameraDir.y;
        if (
          wall.kind === "exterior"
          && facing <= 0.2
          && Math.max(top.start, top.end) <= model.cutaway.curbHeight + 1
        ) {
          failures.push(`${degrees}° ${wall.id} 侧墙被削成矮墙（facing=${facing.toFixed(2)}）`);
          failingAngles.add(degrees);
        }
      }
      if (visibleWalls < 0) {
        visibleWalls = visible;
      } else if (visible !== visibleWalls) {
        failures.push(`${degrees}° 可见墙段数 ${visible} 与基准 ${visibleWalls} 不一致`);
        failingAngles.add(degrees);
      }

      // 2) 同一墙线（共线同法向同类型）在共享节点处顶面等高，不留半截墙片。
      for (const node of nodes) {
        const byLine = new Map<string, number[]>();
        for (const wall of node.walls) {
          const top = tops.get(wall.id)!;
          const height = nodeKey(wall.a) === node.key ? top.start : top.end;
          const line = `${wall.kind}:${wall.normal.x.toFixed(2)},${wall.normal.y.toFixed(2)}`;
          const values = byLine.get(line) ?? [];
          values.push(height);
          byLine.set(line, values);
        }
        for (const values of byLine.values()) {
          for (const value of values) {
            if (Math.abs(value - values[0]) > 0.01) {
              failures.push(`${degrees}° 节点 ${node.key} 同墙线高度台阶 ${values[0].toFixed(1)}/${value.toFixed(1)}`);
              failingAngles.add(degrees);
              break;
            }
          }
        }
        // 高度上限：内墙不超过 interiorHeight。
        for (const wall of node.walls) {
          const top = tops.get(wall.id)!;
          const height = Math.max(top.start, top.end);
          const ceiling = wall.kind === "shared" ? limit : model.wallHeight;
          if (height > ceiling + 0.01) {
            failures.push(`${degrees}° ${wall.id} 高度 ${height.toFixed(1)} 超过上限 ${ceiling.toFixed(1)}`);
            failingAngles.add(degrees);
          }
        }
      }

      // 3) 端头收口：转角/T 接补到邻墙远侧面（不漏缝），共线续接不补（不出墙耳）。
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
            failures.push(`${degrees}° ${wall.id} 收口 ${value.toFixed(2)} 不符合邻墙 ${reach.toFixed(2)}`);
            failingAngles.add(degrees);
          }
        }
      }

      // 4) 节点闭合：节点周围「较薄墙厚」见方的区域必须被墙带覆盖，转角不留凹口。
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
            if (!footprints.some((footprint) => inside(probe, footprint.corners))) {
              failures.push(
                `${degrees}° 节点 ${node.key} 在 (${probe.x.toFixed(2)},${probe.y.toFixed(2)}) 有缺口`
              );
              failingAngles.add(degrees);
              ix = 99;
              break;
            }
          }
        }
      }
    }

    if (failures.length > 0) {
      const summary = `失败角度（共 ${failingAngles.size} 个）：${[...failingAngles].sort((a, b) => a - b).join(", ")}`;
      throw new Error(`${summary}\n${failures.slice(0, 24).join("\n")}\n共 ${failures.length} 条`);
    }
    expect(failingAngles.size).toBe(0);
  });

  it("逐角度：相邻 1° 之间墙顶高度连续，不会整段突跳", () => {
    const failures: string[] = [];
    const failingAngles = new Set<number>();
    const stepLimit = model.wallHeight * 0.1;
    let previous = topsAt(0);
    for (let degrees = 0; degrees < 360; degrees += 1) {
      const tops = topsAt(degrees);
      for (const wall of model.walls) {
        const current = tops.get(wall.id)!;
        const before = previous.get(wall.id)!;
        const delta = Math.max(
          Math.abs(current.start - before.start),
          Math.abs(current.end - before.end)
        );
        if (delta > stepLimit) {
          failures.push(`${degrees}° ${wall.id} 高度跳变 ${delta.toFixed(1)}px`);
          failingAngles.add(degrees);
        }
      }
      previous = tops;
    }
    if (failures.length > 0) {
      const summary = `失败角度（共 ${failingAngles.size} 个）：${[...failingAngles].sort((a, b) => a - b).join(", ")}`;
      throw new Error(`${summary}\n${failures.slice(0, 24).join("\n")}`);
    }
    expect(failingAngles.size).toBe(0);
  });
});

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

/**
 * 默认关闭动态剖切后的 0°–360° 旋转扫描。
 *
 * 断言任何方位角下墙体都按真实墙高墙厚完整渲染：墙段数恒定、没有墙段消失、
 * 高度不随角度变化、转角与 T 接节点闭合、互不相接的墙板投影不重叠（无穿模）。
 */
describe("3D 户型关闭剖切扫描（0°–360°，每 5°）", () => {
  const solid = buildSceneModel(layout);
  const solidNodes = collectNodes(solid.walls);

  function solidTopsAt(degrees: number): Map<string, WallTop> {
    const radian = (degrees * Math.PI) / 180;
    return wallTopHeights(
      solid.walls,
      { ...solid.cutaway, cameraDir: { x: Math.sin(radian), y: Math.cos(radian) } },
      solid.bounds
    );
  }

  it("默认不剖切，墙顶等于真实墙高", () => {
    expect(solid.cutaway.enabled).toBe(false);
    for (const wall of solid.walls) {
      expect(wall.top).toEqual({ start: solid.wallHeight, end: solid.wallHeight });
    }
  });

  it("穿模检测自校准：同一墙板自重叠面积等于自身面积", () => {
    const footprints = footprintsAt(solidTopsAt(0), solid.walls);
    expect(footprints.length).toBeGreaterThan(0);
    for (const footprint of footprints.slice(0, 4)) {
      const area = Math.abs(signedArea(footprint.corners));
      expect(area).toBeGreaterThan(1);
      expect(overlapArea(footprint.corners, footprint.corners)).toBeCloseTo(area, 6);
    }
  });

  it("逐角度：墙段数恒定、无消失、无高度变化、节点闭合、无穿模", () => {
    const failures: string[] = [];
    const failingAngles = new Set<number>();
    let baseline = -1;

    for (let degrees = 0; degrees < 360; degrees += 5) {
      const tops = solidTopsAt(degrees);
      if (tops.size !== solid.walls.length) {
        failures.push(`${degrees}° 墙段数 ${tops.size} 应为 ${solid.walls.length}`);
        failingAngles.add(degrees);
      }
      const footprints = footprintsAt(tops, solid.walls);

      // 1) 墙高不随方位角变化，且每段墙都还有实体墙板。
      let visible = 0;
      for (const wall of solid.walls) {
        const top = tops.get(wall.id)!;
        if (
          Math.abs(top.start - wall.height) > 1e-6
          || Math.abs(top.end - wall.height) > 1e-6
        ) {
          failures.push(
            `${degrees}° ${wall.id} 墙高变化 ${top.start.toFixed(2)}/${top.end.toFixed(2)}，应为 ${wall.height.toFixed(2)}`
          );
          failingAngles.add(degrees);
        }
        const panels = wallPanelsFor(wall, top);
        const area = panels.reduce((sum, panel) => (
          sum + (panel.u1 - panel.u0) * Math.max(
            Math.min(panel.z1, panel.z1End ?? panel.z1) - panel.z0,
            0
          )
        ), 0);
        if (area <= 0.5) {
          failures.push(`${degrees}° ${wall.id} 墙板消失`);
          failingAngles.add(degrees);
        } else {
          visible += 1;
        }
      }
      if (baseline < 0) {
        baseline = visible;
      } else if (visible !== baseline) {
        failures.push(`${degrees}° 可见墙段数 ${visible} 与基准 ${baseline} 不一致`);
        failingAngles.add(degrees);
      }

      // 2) 节点闭合：节点周围「较薄墙厚」见方的区域必须被墙带覆盖。
      for (const node of solidNodes) {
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
            if (!footprints.some((footprint) => inside(probe, footprint.corners))) {
              failures.push(
                `${degrees}° 节点 ${node.key} 在 (${probe.x.toFixed(2)},${probe.y.toFixed(2)}) 有缺口`
              );
              failingAngles.add(degrees);
              ix = 99;
              break;
            }
          }
        }
      }

      // 3) 无穿模：互不相接的墙板投影不应重叠（相接墙在节点处按半墙厚收口）。
      for (let left = 0; left < footprints.length; left += 1) {
        for (let right = left + 1; right < footprints.length; right += 1) {
          const a = footprints[left];
          const b = footprints[right];
          if (a.wall.id === b.wall.id || sharesNode(a.wall, b.wall)) {
            continue;
          }
          const area = overlapArea(a.corners, b.corners);
          if (area > 0.5) {
            failures.push(
              `${degrees}° ${a.wall.id} 与 ${b.wall.id} 穿模 ${area.toFixed(1)}px²`
            );
            failingAngles.add(degrees);
          }
        }
      }
    }

    if (failures.length > 0) {
      const summary = `失败角度（共 ${failingAngles.size} 个）：${[...failingAngles].sort((a, b) => a - b).join(", ")}`;
      throw new Error(`${summary}\n${failures.slice(0, 24).join("\n")}\n共 ${failures.length} 条`);
    }
    expect(failingAngles.size).toBe(0);
  });
});
