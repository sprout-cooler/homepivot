import { describe, expect, it } from "vitest";
import { buildSceneModel } from "../src/scene-model";
import { buildPlan3D } from "../src/plan-3d";
import type { LayoutFurniture, LayoutRoom } from "../../../packages/shared/src/index";
import { furnitureCatalogEntry } from "../src/furniture-catalog";

const rooms: LayoutRoom[] = [
  { id: "living", name: "客厅", x: 100, y: 100, width: 300, height: 200 },
  { id: "bedroom", name: "卧室", x: 400, y: 100, width: 200, height: 200 }
];

const furniture: LayoutFurniture[] = [
  {
    id: "sofa-1",
    kind: "sofa",
    x: 200,
    y: 180,
    widthM: 2.1,
    depthM: 0.9,
    rotation: 90,
    color: "#123456",
    updatedAt: "2026-12-12T00:00:00.000Z"
  },
  {
    id: "plant-1",
    kind: "plant",
    x: 900,
    y: 600,
    widthM: 0.5,
    depthM: 0.5,
    rotation: 0,
    color: null,
    updatedAt: "2026-12-12T00:00:00.000Z"
  }
];

const layout = {
  width: 1000,
  height: 700,
  calibration: { metersPerPixel: 0.01 },
  rooms,
  devices: [],
  openings: [],
  furniture
};

describe("3D 场景中的用户家具", () => {
  it("家具挂到所在房间，颜色与高度来自目录", () => {
    const model = buildSceneModel(layout);
    expect(model.furniture).toHaveLength(2);
    const sofa = model.furniture.find((item) => item.id === "sofa-1");
    expect(sofa?.roomId).toBe("living");
    expect(sofa?.color).toBe("#123456");
    expect(sofa?.heightM).toBe(furnitureCatalogEntry("sofa").heightM);
    expect(sofa?.rotationDeg).toBe(90);
    const plant = model.furniture.find((item) => item.id === "plant-1");
    expect(plant?.roomId).toBeNull();
    expect(plant?.color).toBe(furnitureCatalogEntry("plant").color);
  });

  it("SVG 轴测回退为家具生成顶面与侧面", () => {
    const scene = buildPlan3D(layout);
    const faces = scene.faces.filter((face) => face.id.startsWith("sofa-1-"));
    expect(faces.length).toBe(5);
    expect(faces.some((face) => face.className === "room-3d-furniture-top")).toBe(true);
    expect(faces.filter((face) => face.className === "room-3d-furniture-side")).toHaveLength(4);
  });
});
