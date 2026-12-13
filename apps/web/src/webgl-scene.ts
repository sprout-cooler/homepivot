import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Entity } from "../../../packages/shared/src/index";
import { floorKindForRoom } from "./plan-render";
import { buildFurniture, type FurnitureMaterial, type FurniturePiece } from "./scene-furniture";
import { makeBackgroundTexture, makeContactShadowTexture, makeFloorTexture } from "./scene-textures";
import {
  deviceModelSpec,
  deviceMountHeightM,
  isDeviceModelId,
  resolveDeviceModel,
  type DeviceMaterial as DeviceModelMaterial,
  type DeviceModelSpec
} from "./device-models";
import {
  wallEndExtensions,
  wallPanelsFor,
  wallPointAt,
  type SceneModel,
  type SceneOpening,
  type ScenePoint,
  type SceneWall,
  type WallEndExtension
} from "./scene-model";
import { MAX_SHADOW_LIGHTS, deviceLightTarget, kelvinToRgb } from "./lighting";

/**
 * WebGL 娃娃屋预览（three.js）。
 *
 * 几何全部来自 SceneModel 与 scene-furniture，本模块只做四件事：
 * 1. 把底座、地面材质、墙体（带深色墙帽）、门窗与家具组装成场景；
 * 2. 每台可控设备挂一盏真实光源，亮度/色温随实体状态缓动，最多 4 盏投影；
 * 3. 轨道相机、raycast 拾取与设备锚点投影，交互语义与 SVG 回退视图一致；
 * 4. 曝光、泛光、环境光与阴影参数对齐参考实现的夜间娃娃屋观感。
 *
 * three.js 只在这个模块里静态引用，组件通过动态 import 加载，保证 2D 页面
 * 不会为首屏付出 WebGL 体积。
 */

const FOV = 24;
const TAP_DELAY = 280;
const LONG_PRESS_DELAY = 450;
const MOVE_THRESHOLD = 6;
const ANCHOR_INTERVAL = 50;
const MAX_PITCH = 1.35;
const MIN_PITCH = 0.32;
/** 窗洞玻璃与窗框厚度（米），窗框比玻璃厚一点才有窗棂感。 */
const GLASS_THICKNESS = 0.03;
const FRAME_BAR = 0.07;

const FURNITURE_COLORS: Record<"dark" | "light", Record<FurnitureMaterial, string>> = {  dark: {
    wood: "#7c5c40",
    linen: "#ddd6c8",
    fabric: "#46565d",
    ceramic: "#d7dfe4",
    metal: "#8f9aa6",
    rug: "#2f3c49",
    dark: "#2b3342",
    green: "#3f6b52"
  },
  light: {
    wood: "#a9784c",
    linen: "#efe6d6",
    fabric: "#6f7b80",
    ceramic: "#f1f3f3",
    metal: "#a9b2bb",
    rug: "#bfb4a2",
    dark: "#5c4736",
    green: "#5c845f"
  }
};

/** 设备模型的材质基色：亮暗主题各一套，发光部件由实体状态覆盖。 */
const DEVICE_MATERIAL_COLORS: Record<"dark" | "light", Record<DeviceModelMaterial, { color: string; roughness: number; metalness: number }>> = {
  dark: {
    shell: { color: "#d7dbe0", roughness: 0.42, metalness: 0.05 },
    shade: { color: "#f3e3c2", roughness: 0.55, metalness: 0.02 },
    metal: { color: "#8f9aa6", roughness: 0.35, metalness: 0.7 },
    glass: { color: "#9fd0ff", roughness: 0.18, metalness: 0.1 },
    vent: { color: "#2b3342", roughness: 0.6, metalness: 0.08 },
    accent: { color: "#1f2733", roughness: 0.4, metalness: 0.3 }
  },
  light: {
    shell: { color: "#f2f3f4", roughness: 0.42, metalness: 0.05 },
    shade: { color: "#ffe9c4", roughness: 0.55, metalness: 0.02 },
    metal: { color: "#a9b2bb", roughness: 0.35, metalness: 0.7 },
    glass: { color: "#5f8fbf", roughness: 0.18, metalness: 0.1 },
    vent: { color: "#5c6470", roughness: 0.6, metalness: 0.08 },
    accent: { color: "#3a414c", roughness: 0.4, metalness: 0.3 }
  }
};

export interface SceneAnchor {
  x: number;
  y: number;
  radius: number;
}

export interface WebGLSceneCallbacks {
  onTap: (entityId: string) => void;
  onDoubleTap: (entityId: string) => void;
  onLongPress: (entityId: string) => void;
  onBackgroundTap: () => void;
  onSelect: (entityId: string | null) => void;
  onAnchor: (anchor: SceneAnchor | null) => void;
  onError?: (error: unknown) => void;
}

export interface WebGLSceneOptions {
  canvas: HTMLCanvasElement;
  model: SceneModel;
  entities: Entity[];
  callbacks: WebGLSceneCallbacks;
  /**
   * 缩略预览模式：关闭泛光/阴影/环境贴图与指针交互，只保留基础渲染，
   * 让 2D 编辑页右侧的小窗可以随编辑实时刷新而不抢 GPU。
   */
  preview?: boolean;
}

export interface WebGLSceneHandle {
  setModel: (model: SceneModel) => void;
  setEntities: (entities: Entity[]) => void;
  setSelected: (entityId: string | null) => void;
  /** 面板锚点跟随的实体；面板打开时即使点击空白取消选中也要保持锚点。 */
  setAnchorTarget: (entityId: string | null) => void;
  dispose: () => void;
}

interface DeviceObject {
  entityId: string;
  /** 选中时整体缩放的根对象：通用节点是光球，模型是整组网格。 */
  root: THREE.Object3D;
  halo: THREE.Sprite;
  hit: THREE.Mesh;
  label: THREE.Sprite;
  labelName: string;
  position: THREE.Vector3;
  /** 随实体开关发光的材质（灯具灯罩、空调指示灯等）。 */
  glowMaterials: THREE.MeshStandardMaterial[];
  /** 选中时根对象的放大倍数。 */
  selectScale: number;
}

interface LightEntry {
  entityId: string;
  light: THREE.PointLight;
  targetIntensity: number;
  targetColor: THREE.Color;
  world: THREE.Vector3;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      const map = (material as THREE.MeshStandardMaterial).map;
      // 地面贴图按主题缓存复用，重建场景时不能跟着材质一起销毁。
      if (map && map.userData.persistent !== true) {
        map.dispose();
      }
      material.dispose();
    }
  });
}

function makeLabelTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = "600 44px system-ui, -apple-system, 'Segoe UI', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = "rgba(0, 0, 0, 0.55)";
    context.shadowBlur = 14;
    context.fillStyle = color;
    context.fillText(text.length > 14 ? `${text.slice(0, 13)}…` : text, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 设备光晕：一张径向渐变贴图，做成始终面向相机的 sprite。 */
function makeHaloTexture(color: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.35, `${color}66`);
    gradient.addColorStop(1, `${color}00`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.persistent = true;
  texture.needsUpdate = true;
  return texture;
}

export function createWebGLScene(options: WebGLSceneOptions): WebGLSceneHandle {
  const { canvas, callbacks } = options;
  const preview = options.preview === true;
  let model = options.model;
  let entities = options.entities;
  let entityMap = new Map(entities.map((entity) => [entity.id, entity]));
  let selectedId: string | null = null;
  let anchorTargetId: string | null = null;
  let hoverId: string | null = null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(preview ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !preview;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(model.palette.background);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);

  // 预览模式不需要泛光与浮点缓冲，直接走默认帧缓冲，省掉一整套后处理开销。
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  if (!preview) {
    // HDR 渲染目标 + 4x MSAA：泛光需要浮点缓冲，抗锯齿由 composer 承担。
    const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4
    });
    composer = new EffectComposer(renderer, composerTarget);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.5, 1.0);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  let environmentMap: THREE.Texture | null = null;
  if (!preview) {
    // 程序化环境贴图给金属/玻璃一点层次，强度压低，避免冲淡夜间氛围。
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = new RoomEnvironment();
    environmentMap = pmrem.fromScene(environment, 0.04).texture;
    scene.environment = environmentMap;
    scene.environmentIntensity = 0.22;
    environment.dispose();
    pmrem.dispose();
  }

  const shellGroup = new THREE.Group();
  const shellWallGroup = new THREE.Group();
  const furnitureGroup = new THREE.Group();
  const deviceGroup = new THREE.Group();
  const lightGroup = new THREE.Group();
  scene.add(shellGroup, shellWallGroup, furnitureGroup, deviceGroup, lightGroup);
  // 墙身材质按颜色缓存：重建墙体几何时材质与着色器保持复用。
  const materialCache = new Map<string, THREE.Material>();
  function cachedMaterial<T extends THREE.Material>(key: string, create: () => T): T {
    const existing = materialCache.get(key) as T | undefined;
    if (existing) {
      return existing;
    }
    const created = create();
    materialCache.set(key, created);
    return created;
  }

  const hemisphere = new THREE.HemisphereLight(0x8ea6ff, 0x0b0e17, 0.42);
  const moon = new THREE.DirectionalLight(0xa9c0ff, 0.6);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.04;
  moon.shadow.radius = 4;
  const fillLight = new THREE.DirectionalLight(0x6f86b8, 0.18);
  scene.add(hemisphere, moon, moon.target, fillLight, fillLight.target);

  const haloTexture = makeHaloTexture("#ffd9a8");
  const contactShadowTexture = makeContactShadowTexture();

  const deviceObjects = new Map<string, DeviceObject>();
  const lights: LightEntry[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  // 相机状态：方位角、俯仰角、距离；目标点固定在户型中心上方。
  let azimuth = Math.PI / 4;
  let pitch = 0.95;
  let distance = 24;
  const focus = new THREE.Vector3();

  let disposed = false;
  let frameHandle = 0;
  let lastFrame = 0;
  let lastAnchorAt = 0;
  let lastAnchor: SceneAnchor | null = null;
  let tapTimer: number | null = null;
  let longTimer: number | null = null;
  let lastTap: { id: string; at: number } | null = null;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const activePointers = new Map<number, { x: number; y: number }>();
  let gesture: { pointerId: number; startX: number; startY: number; moved: boolean; longFired: boolean; hit: string | null } | null = null;
  let pinchDistance = 0;

  function toWorld(x: number, y: number): { x: number; z: number } {
    const bounds = model.bounds;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    return { x: (x - cx) * model.unitScale, z: (y - cy) * model.unitScale };
  }

  function houseSpan(): number {
    const bounds = model.bounds;
    return Math.max(
      (bounds.maxX - bounds.minX) * model.unitScale,
      (bounds.maxY - bounds.minY) * model.unitScale,
      1
    );
  }

  function addPlinth(radius: number): void {
    const bounds = model.bounds;
    const width = Math.max(1.2, (bounds.maxX - bounds.minX) * model.unitScale + 0.7);
    const depth = Math.max(1.2, (bounds.maxY - bounds.minY) * model.unitScale + 0.7);
    const material = new THREE.MeshStandardMaterial({
      color: model.palette.ground,
      roughness: 0.92,
      metalness: 0.04
    });
    const plinth = new THREE.Mesh(
      new RoundedBoxGeometry(width, 0.3, depth, 3, Math.min(0.09, radius * 0.02)),
      material
    );
    plinth.position.set(0, -0.152, 0);
    plinth.receiveShadow = true;
    plinth.name = "plinth";
    shellGroup.add(plinth);
  }

  function frameModel(reset: boolean): void {
    const bounds = model.bounds;
    const center = toWorld((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2);
    focus.set(center.x, model.wallHeight * model.unitScale * 0.25, center.z);
    const radius = houseSpan() / 2;
    if (reset) {
      distance = Math.min(120, Math.max(4.5, (radius / Math.tan((FOV / 2) * Math.PI / 180)) * 1.35));
      azimuth = Math.PI / 4;
      pitch = 0.8;
    }
    moon.position.set(radius * 1.6, Math.max(6, model.wallHeight * model.unitScale * 3.4), radius * 1.1);
    moon.target.position.set(0, 0, 0);
    fillLight.position.set(-radius * 1.4, Math.max(3, model.wallHeight * model.unitScale * 1.6), -radius * 1.2);
    fillLight.target.position.set(0, 0, 0);
    moon.shadow.camera.left = -radius * 1.7;
    moon.shadow.camera.right = radius * 1.7;
    moon.shadow.camera.top = radius * 1.7;
    moon.shadow.camera.bottom = -radius * 1.7;
    moon.shadow.camera.near = 0.5;
    moon.shadow.camera.far = Math.max(20, radius * 8);
    moon.shadow.camera.updateProjectionMatrix();
  }

  function applyCamera(): void {
    const horizontal = Math.cos(pitch) * distance;
    camera.position.set(
      Math.sin(azimuth) * horizontal,
      focus.y + Math.sin(pitch) * distance,
      Math.cos(azimuth) * horizontal
    );
    camera.lookAt(focus);
    camera.updateMatrixWorld();
  }

  function wallSideColor(wall: SceneWall): string {
    const palette = model.palette;
    return wall.kind === "shared" ? palette.wallInterior : palette.wallExterior;
  }

  /**
   * 单块墙板的挤出体：顶面水平，底面平整。
   * 法线按面写死分组，顶面单独一组用墙帽材质。
   */
  function wallPanelGeometry(
    lengthM: number,
    heightM: number,
    thicknessM: number
  ): THREE.BufferGeometry {
    const half = Math.max(0.005, thicknessM / 2);
    const x0 = -lengthM / 2;
    const x1 = lengthM / 2;
    const positions: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    const b0 = [x0, 0, -half];
    const b1 = [x1, 0, -half];
    const b2 = [x1, 0, half];
    const b3 = [x0, 0, half];
    const t0 = [x0, heightM, -half];
    const t1 = [x1, heightM, -half];
    const t2 = [x1, heightM, half];
    const t3 = [x0, heightM, half];
    // 两个侧面、底面与两个端面共用墙身材质。
    quad(b0, t0, t1, b1);
    quad(b2, t2, t3, b3);
    quad(b0, b1, b2, b3);
    quad(b3, t3, t0, b0);
    quad(b1, t1, t2, b2);
    const sideCount = positions.length / 3;
    // 顶面单独一组，换成深色墙帽。
    quad(t0, t3, t2, t1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    geometry.addGroup(0, sideCount, 0);
    geometry.addGroup(sideCount, positions.length / 3 - sideCount, 1);
    return geometry;
  }

  /**
   * 墙段挤出：墙厚取该墙自己的厚度，墙高取真实墙高；转角与 T 接按邻墙半厚
   * 外扩，收口处不留缺口也不长出墙耳。
   */
  function addWall(wall: SceneWall, extension: WallEndExtension): void {
    const thickness = wall.thickness * model.unitScale;
    const panels = wallPanelsFor(wall);
    const rotation = -Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
    const sideColor = wallSideColor(wall);
    const side = cachedMaterial(`wall-side:${sideColor}`, () => (
      new THREE.MeshStandardMaterial({
        color: sideColor,
        roughness: 0.95,
        metalness: 0.02
      })
    ));
    const cap = cachedMaterial(`wall-cap:${model.palette.wallTop}`, () => new THREE.MeshStandardMaterial({
      color: model.palette.wallTop,
      roughness: 0.82,
      metalness: 0.04
    }));
    const materials = [side, cap];
    for (const panel of panels) {
      const u0 = panel.u0 <= 0.5 ? panel.u0 - extension.start : panel.u0;
      const u1 = panel.u1 >= wall.length - 0.5 ? panel.u1 + extension.end : panel.u1;
      const length = Math.max(0.01, (u1 - u0) * model.unitScale);
      const height = Math.max(0.005, (panel.z1 - panel.z0) * model.unitScale);
      const center = wallPointAt(wall, (u0 + u1) / 2, 0);
      const world = toWorld(center.x, center.y);
      const mesh = new THREE.Mesh(wallPanelGeometry(length, height, thickness), materials);
      mesh.position.set(world.x, panel.z0 * model.unitScale, world.z);
      mesh.rotation.y = rotation;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      shellWallGroup.add(mesh);
    }
  }

  function addFloor(outline: ScenePoint[], index: number, kind: "wood" | "tile"): void {
    if (outline.length < 3) {
      return;
    }
    const shape = new THREE.Shape();
    outline.forEach((point, pointIndex) => {
      const world = toWorld(point.x, point.y);
      // Shape 在 XY 平面构建，旋转 -90° 后 x→x、y→z，法线正好朝上。
      if (pointIndex === 0) {
        shape.moveTo(world.x, -world.z);
      } else {
        shape.lineTo(world.x, -world.z);
      }
    });
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    const texture = makeFloorTexture(kind, model.theme);
    const material = new THREE.MeshStandardMaterial({
      color: index % 2 === 1 ? "#ececec" : "#ffffff",
      map: texture,
      roughness: 0.88,
      metalness: 0
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = 0.012;
    mesh.receiveShadow = true;
    shellGroup.add(mesh);
  }

  function openingTransform(wall: SceneWall, opening: SceneOpening, localTop: number): {
    group: THREE.Group;
    width: number;
    sill: number;
    head: number;
  } {
    const rotation = -Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
    const center = wallPointAt(wall, (opening.u0 + opening.u1) / 2, 0);
    const world = toWorld(center.x, center.y);
    const group = new THREE.Group();
    group.position.set(world.x, 0, world.z);
    group.rotation.y = rotation;
    return {
      group,
      width: Math.max(0.01, (opening.u1 - opening.u0) * model.unitScale),
      sill: opening.sill * model.unitScale,
      head: Math.min(opening.head, localTop) * model.unitScale
    };
  }

  function addWindow(wall: SceneWall, opening: SceneOpening, localTop: number): void {
    const { group, width, sill, head } = openingTransform(wall, opening, localTop);
    const height = Math.max(0.01, head - sill);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.03, height - 0.03, GLASS_THICKNESS),
      cachedMaterial(`glass:${model.theme}`, () => new THREE.MeshPhysicalMaterial({
        color: model.palette.glass,
        emissive: model.palette.glass,
        emissiveIntensity: model.theme === "light" ? 0.08 : 0.26,
        transparent: true,
        opacity: model.theme === "light" ? 0.32 : 0.2,
        roughness: 0.06,
        metalness: 0.1
      }))
    );
    glass.position.y = sill + height / 2;
    group.add(glass);

    const frameMaterial = cachedMaterial(`frame:${model.palette.frame}`, () => new THREE.MeshStandardMaterial({
      color: model.palette.frame,
      roughness: 0.45,
      metalness: 0.18
    }));
    const barDepth = Math.max(0.05, wall.thickness * model.unitScale * 0.9);
    const horizontal = new THREE.BoxGeometry(width, FRAME_BAR, barDepth);
    const top = new THREE.Mesh(horizontal, frameMaterial);
    top.position.set(0, head - FRAME_BAR / 2, 0);
    const bottom = new THREE.Mesh(horizontal, frameMaterial);
    bottom.position.set(0, sill + FRAME_BAR / 2, 0);
    const vertical = new THREE.BoxGeometry(FRAME_BAR, height, barDepth);
    const left = new THREE.Mesh(vertical, frameMaterial);
    left.position.set(-width / 2 + FRAME_BAR / 2, sill + height / 2, 0);
    const right = new THREE.Mesh(vertical, frameMaterial);
    right.position.set(width / 2 - FRAME_BAR / 2, sill + height / 2, 0);
    for (const bar of [top, bottom, left, right]) {
      bar.castShadow = true;
      group.add(bar);
    }
    shellWallGroup.add(group);
  }

  function addOpenings(wall: SceneWall): void {
    for (const opening of wall.openings) {
      const head = Math.min(opening.head, wall.height);
      if (head - opening.sill < 0.5 || opening.sill >= wall.height - 0.5) {
        continue;
      }
      if (opening.kind === "window") {
        addWindow(wall, opening, wall.height);
      }
    }
  }

  function furnitureMaterial(kind: FurnitureMaterial): THREE.MeshStandardMaterial {
    const palette = FURNITURE_COLORS[model.theme];
    const rough: Record<FurnitureMaterial, number> = {
      wood: 0.72,
      linen: 0.9,
      fabric: 0.88,
      ceramic: 0.35,
      metal: 0.32,
      rug: 1,
      dark: 0.68,
      green: 0.9
    };
    return new THREE.MeshStandardMaterial({
      color: palette[kind],
      roughness: rough[kind],
      metalness: kind === "metal" ? 0.6 : 0.02
    });
  }

  function addFurniture(
    piece: FurniturePiece,
    materials: Map<FurnitureMaterial, THREE.MeshStandardMaterial>,
    colorOverride?: string
  ): void {
    let material: THREE.MeshStandardMaterial;
    if (colorOverride) {
      material = new THREE.MeshStandardMaterial({ color: colorOverride, roughness: 0.78, metalness: 0.02 });
    } else {
      const cached = materials.get(piece.material);
      if (cached) {
        material = cached;
      } else {
        material = furnitureMaterial(piece.material);
        materials.set(piece.material, material);
      }
    }
    const width = Math.max(0.02, piece.widthM);
    const depth = Math.max(0.02, piece.depthM);
    const height = Math.max(0.01, piece.heightM);
    const radius = Math.max(0.004, Math.min(width, depth, height) * piece.round);
    const geometry = new RoundedBoxGeometry(width, height, depth, 2, radius);
    const mesh = new THREE.Mesh(geometry, material);
    const world = toWorld(piece.x, piece.y);
    mesh.position.set(world.x, piece.liftM + height / 2, world.z);
    mesh.rotation.y = piece.rotation;
    mesh.castShadow = piece.material !== "rug";
    mesh.receiveShadow = true;
    furnitureGroup.add(mesh);

    // 家具落点的软阴影：一张渐变贴图铺在地上，比逐件投影便宜也更柔和。
    if (piece.material !== "rug" && piece.liftM < 0.05 && height > 0.2) {
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(width * 1.3, depth * 1.3),
        new THREE.MeshBasicMaterial({
          map: contactShadowTexture,
          transparent: true,
          opacity: 0.5,
          depthWrite: false
        })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(world.x, 0.02, world.z);
      shadow.renderOrder = 1;
      furnitureGroup.add(shadow);
    }
  }

  function buildFurnitureGroup(): void {
    disposeObject(furnitureGroup);
    furnitureGroup.clear();
    const materials = new Map<FurnitureMaterial, THREE.MeshStandardMaterial>();
    // 手动摆过家具的房间不再自动生成成套家具，避免两套家具叠在一起。
    const manualRooms = new Set(
      model.furniture
        .map((item) => item.roomId)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    );
    const pieces = buildFurniture(
      model.rooms.filter((room) => !manualRooms.has(room.id)),
      model.metersPerPixel
    );
    for (const piece of pieces) {
      addFurniture(piece, materials);
    }
    for (const item of model.furniture) {
      // 家具库里的设备类模型按真实低多边形外形渲染，而不是挤成一个方块。
      if (isDeviceModelId(item.kind)) {
        const built = buildDeviceModelGroup(
          deviceModelSpec(item.kind),
          toWorld(item.x, item.y),
          (item.rotationDeg * Math.PI) / 180
        );
        furnitureGroup.add(built.group);
        continue;
      }
      addFurniture({
        key: item.id,
        roomId: item.roomId ?? "",
        material: "wood",
        x: item.x,
        y: item.y,
        widthM: item.widthM,
        depthM: item.depthM,
        heightM: item.heightM,
        liftM: 0,
        rotation: (item.rotationDeg * Math.PI) / 180,
        round: 0.16
      }, materials, item.color);
    }
  }

  function buildWallShell(): void {
    shellWallGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    });
    shellWallGroup.clear();
    const extensions = wallEndExtensions(model.walls);
    for (const wall of model.walls) {
      addWall(wall, extensions.get(wall.id) ?? { start: 0, end: 0 });
      addOpenings(wall);
    }
    renderer.shadowMap.needsUpdate = true;
  }

  function buildShell(): void {
    disposeObject(shellGroup);
    shellGroup.clear();
    addPlinth(houseSpan() / 2);
    for (const [index, room] of model.rooms.entries()) {
      addFloor(room.outline, index, floorKindForRoom(room.name));
    }
    buildWallShell();
    buildFurnitureGroup();
  }

  /** 设备模型材质：同一模型内按「材质 + 是否发光」复用。 */
  function deviceMaterial(
    kind: DeviceModelMaterial,
    glow: boolean,
    cache: Map<string, THREE.MeshStandardMaterial>
  ): THREE.MeshStandardMaterial {
    const key = `${kind}:${glow ? 1 : 0}`;
    const existing = cache.get(key);
    if (existing) {
      return existing;
    }
    const base = DEVICE_MATERIAL_COLORS[model.theme][kind];
    const material = new THREE.MeshStandardMaterial({
      color: base.color,
      emissive: base.color,
      emissiveIntensity: glow ? 0.14 : 0,
      roughness: base.roughness,
      metalness: base.metalness,
      userData: { baseColor: base.color, baseEmissive: glow ? 0.14 : 0 }
    });
    cache.set(key, material);
    return material;
  }

  /** 按设备模型目录拼出低多边形网格组；发光部件单独登记，供实体开关联动。 */
  function buildDeviceModelGroup(
    spec: DeviceModelSpec,
    world: { x: number; z: number },
    rotationY = 0
  ): {
    group: THREE.Group;
    glowMaterials: THREE.MeshStandardMaterial[];
    anchorY: number;
  } {
    const anchorY = deviceMountHeightM(spec, model.wallHeight * model.unitScale);
    const group = new THREE.Group();
    group.position.set(world.x, anchorY, world.z);
    group.rotation.y = rotationY;
    const cache = new Map<string, THREE.MeshStandardMaterial>();
    const glowMaterials: THREE.MeshStandardMaterial[] = [];
    for (const primitive of spec.primitives) {
      const material = deviceMaterial(primitive.material, primitive.glow === true, cache);
      if (primitive.glow && !glowMaterials.includes(material)) {
        glowMaterials.push(material);
      }
      let geometry: THREE.BufferGeometry;
      if (primitive.shape === "box") {
        const round = Math.min(
          primitive.round ?? 0,
          Math.min(primitive.width, primitive.height, primitive.depth) / 2
        );
        geometry = round > 0.002
          ? new RoundedBoxGeometry(primitive.width, primitive.height, primitive.depth, 2, round)
          : new THREE.BoxGeometry(primitive.width, primitive.height, primitive.depth);
      } else if (primitive.shape === "cylinder") {
        geometry = new THREE.CylinderGeometry(
          primitive.radiusTop,
          primitive.radiusBottom,
          primitive.height,
          primitive.segments ?? 20
        );
      } else {
        geometry = new THREE.SphereGeometry(primitive.radius, 16, 12);
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(primitive.x, primitive.y, primitive.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return { group, glowMaterials, anchorY };
  }

  function buildDevices(): void {
    disposeObject(deviceGroup);
    deviceGroup.clear();
    disposeObject(lightGroup);
    lightGroup.clear();
    deviceObjects.clear();
    lights.length = 0;
    hitMeshes.length = 0;

    const orbRadius = Math.max(0.11, model.wallThickness * model.unitScale * 1.3);
    const lightDistance = Math.max(4, model.wallHeight * model.unitScale * 2.6);

    for (const device of model.devices) {
      const world = toWorld(device.x, device.y);
      const entity = entityMap.get(device.entityId);
      const name = entity?.name ?? device.entityId;

      const modelId = resolveDeviceModel(entity?.domain, device.model);
      const spec = modelId ? deviceModelSpec(modelId) : null;
      let root: THREE.Object3D;
      let glowMaterials: THREE.MeshStandardMaterial[];
      let center: THREE.Vector3;
      let haloScale: number;
      let hitRadius: number;
      let labelOffset: number;
      let selectScale: number;

      if (spec) {
        const built = buildDeviceModelGroup(spec, world);
        root = built.group;
        glowMaterials = built.glowMaterials;
        center = new THREE.Vector3(world.x, built.anchorY + spec.halo.y, world.z);
        haloScale = spec.halo.scale;
        hitRadius = spec.hitRadiusM;
        labelOffset = spec.hitRadiusM + 0.2;
        selectScale = 1.06;
        deviceGroup.add(root);
      } else {
        const stemHeight = Math.max(0.2, device.height * model.unitScale);
        const material = new THREE.MeshStandardMaterial({
          color: model.palette.device,
          emissive: model.palette.device,
          emissiveIntensity: 0.18,
          roughness: 0.3,
          metalness: 0.2,
          userData: { baseColor: model.palette.device, baseEmissive: 0.16 }
        });
        const orb = new THREE.Mesh(new THREE.SphereGeometry(orbRadius, 24, 16), material);
        orb.position.set(world.x, stemHeight, world.z);
        orb.castShadow = false;
        deviceGroup.add(orb);
        root = orb;
        glowMaterials = [material];
        center = new THREE.Vector3(world.x, stemHeight, world.z);
        haloScale = orbRadius * 6;
        hitRadius = Math.max(0.35, orbRadius * 2.6);
        labelOffset = orbRadius * 2.4;
        selectScale = 1.4;
      }

      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: haloTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      }));
      halo.position.copy(center);
      halo.scale.setScalar(haloScale);
      halo.renderOrder = 9;
      deviceGroup.add(halo);

      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(hitRadius, 10, 8),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hit.position.copy(center);
      hit.userData.entityId = device.entityId;
      deviceGroup.add(hit);
      hitMeshes.push(hit);

      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeLabelTexture(name, model.palette.label),
        transparent: true,
        depthWrite: false,
        depthTest: false
      }));
      label.position.set(world.x, center.y + labelOffset, world.z);
      label.scale.set(1.0, 0.25, 1);
      label.renderOrder = 10;
      label.visible = false;
      deviceGroup.add(label);

      deviceObjects.set(device.entityId, {
        entityId: device.entityId,
        root,
        halo,
        hit,
        label,
        labelName: name,
        position: center,
        glowMaterials,
        selectScale
      });

      const light = new THREE.PointLight(0xffd9a8, 0, lightDistance, 2);
      light.position.copy(center);
      light.castShadow = false;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.0015;
      lightGroup.add(light);
      lights.push({
        entityId: device.entityId,
        light,
        targetIntensity: 0,
        targetColor: new THREE.Color(0xffd9a8),
        world: center.clone()
      });
    }
    applySelection();
    applyEntities();
  }

  function applyEntities(): void {
    entityMap = new Map(entities.map((entity) => [entity.id, entity]));
    const active: LightEntry[] = [];
    for (const entry of lights) {
      const entity = entityMap.get(entry.entityId);
      const object = deviceObjects.get(entry.entityId);
      if (!entity || !object) {
        entry.targetIntensity = 0;
        continue;
      }
      if (object.labelName !== entity.name) {
        object.labelName = entity.name;
        const material = object.label.material as THREE.SpriteMaterial;
        material.map?.dispose();
        material.map = makeLabelTexture(entity.name, model.palette.label);
        material.needsUpdate = true;
      }
      const target = deviceLightTarget(entity, model.deviceHeight);
      if (target.active) {
        const rgb = kelvinToRgb(target.kelvin);
        entry.targetColor.setRGB(rgb.r, rgb.g, rgb.b);
        // 参考实现的亮度曲线：按亮度做 1.5 次幂压缩，低亮度时也不至于完全黑掉。
        entry.targetIntensity = entity.domain === "light"
          ? 1.6 + 13 * Math.pow(target.intensity, 1.5)
          : 0.6 + 2.2 * target.intensity;
        active.push(entry);
        for (const material of object.glowMaterials) {
          material.color.setRGB(rgb.r, rgb.g, rgb.b);
          material.emissive.setRGB(rgb.r, rgb.g, rgb.b);
          material.emissiveIntensity = 0.8 + 1.7 * Math.pow(target.intensity, 0.7);
        }
        (object.halo.material as THREE.SpriteMaterial).color.setRGB(rgb.r, rgb.g, rgb.b);
      } else {
        entry.targetIntensity = 0;
        for (const material of object.glowMaterials) {
          const baseColor = typeof material.userData.baseColor === "string"
            ? material.userData.baseColor
            : model.palette.device;
          const baseEmissive = typeof material.userData.baseEmissive === "number"
            ? material.userData.baseEmissive
            : 0.16;
          material.color.set(baseColor);
          material.emissive.set(baseColor);
          material.emissiveIntensity = baseEmissive;
        }
      }
    }
    // 阴影只给最亮的若干盏，其余光源仅发光，控制移动端阴影贴图开销。
    active.sort((left, right) => right.targetIntensity - left.targetIntensity);
    const shadowed = new Set(active.slice(0, MAX_SHADOW_LIGHTS).map((entry) => entry.entityId));
    let changed = false;
    for (const entry of lights) {
      const cast = shadowed.has(entry.entityId);
      if (entry.light.castShadow !== cast) {
        entry.light.castShadow = cast;
        changed = true;
      }
      entry.light.visible = entry.targetIntensity > 0.01 || entry.light.intensity > 0.01;
    }
    if (changed) {
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function applySelection(): void {
    for (const [entityId, object] of deviceObjects) {
      const selected = entityId === selectedId;
      const focused = selected || entityId === hoverId;
      object.root.scale.setScalar(selected ? object.selectScale : 1);
      object.hit.scale.setScalar(selected ? 1.2 : 1);
      object.label.visible = focused;
      // 选中只放大与显示名称，灯本身的色温发光交给 applyEntities 决定。
      if (selected && entityMap.has(entityId)) {
        for (const material of object.glowMaterials) {
          material.emissiveIntensity = Math.max(material.emissiveIntensity, 1.2);
        }
      }
    }
  }

  function applyTheme(): void {
    const palette = model.palette;
    scene.background = makeBackgroundTexture(model.theme);
    renderer.setClearColor(palette.background, 1);
    const light = model.theme === "light";
    hemisphere.color.set(light ? 0xfdfbf6 : 0x8ea6ff);
    hemisphere.groundColor.set(light ? 0xd9cfbe : 0x171008);
    hemisphere.intensity = light ? 0.7 : 0.32;
    moon.color.set(light ? 0xfff2dc : 0xa9c0ff);
    moon.intensity = light ? 1.45 : 0.5;
    fillLight.color.set(light ? 0xd7e2ff : 0x6f86b8);
    fillLight.intensity = light ? 0.2 : 0.16;
    renderer.toneMappingExposure = light ? 0.86 : 1.06;
    scene.environmentIntensity = light ? 0.22 : 0.2;
    if (bloom) {
      bloom.strength = light ? 0.06 : 0.46;
      bloom.radius = light ? 0.4 : 0.56;
      bloom.threshold = light ? 1.05 : 1.0;
    }
  }

  function pickEntity(event: PointerEvent): string | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return null;
    }
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    const first = hits[0]?.object.userData.entityId;
    return typeof first === "string" ? first : null;
  }

  function clearTapTimer(): void {
    if (tapTimer !== null) {
      window.clearTimeout(tapTimer);
      tapTimer = null;
    }
  }

  function clearLongTimer(): void {
    if (longTimer !== null) {
      window.clearTimeout(longTimer);
      longTimer = null;
    }
  }

  function handleTap(entityId: string): void {
    const at = Date.now();
    if (lastTap && lastTap.id === entityId && at - lastTap.at <= TAP_DELAY) {
      lastTap = null;
      clearTapTimer();
      callbacks.onDoubleTap(entityId);
      return;
    }
    lastTap = { id: entityId, at };
    clearTapTimer();
    tapTimer = window.setTimeout(() => {
      tapTimer = null;
      lastTap = null;
      callbacks.onTap(entityId);
    }, TAP_DELAY);
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    canvas.setPointerCapture?.(event.pointerId);
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const hit = pickEntity(event);
    gesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      longFired: false,
      hit
    };
    if (event.pointerType !== "mouse" && hit) {
      clearLongTimer();
      longTimer = window.setTimeout(() => {
        if (gesture && !gesture.moved && gesture.hit) {
          gesture.longFired = true;
          navigator.vibrate?.(12);
          callbacks.onLongPress(gesture.hit);
        }
      }, LONG_PRESS_DELAY);
    }
    if (activePointers.size === 2) {
      const [first, second] = [...activePointers.values()];
      pinchDistance = Math.hypot(first.x - second.x, first.y - second.y);
      if (gesture) {
        gesture.moved = true;
        clearLongTimer();
      }
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const previous = activePointers.get(event.pointerId);
    if (!previous) {
      if (event.pointerType === "mouse") {
        const hovered = pickEntity(event);
        canvas.style.cursor = hovered ? "pointer" : "grab";
        if (hovered !== hoverId) {
          hoverId = hovered;
          applySelection();
        }
      }
      return;
    }
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activePointers.size === 2) {
      const [first, second] = [...activePointers.values()];
      const next = Math.hypot(first.x - second.x, first.y - second.y);
      if (pinchDistance > 0 && next > 0) {
        distance = Math.min(120, Math.max(2.5, distance * (pinchDistance / next)));
      }
      pinchDistance = next;
      return;
    }
    if (!gesture) {
      return;
    }
    if (!gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > MOVE_THRESHOLD) {
      gesture.moved = true;
      clearLongTimer();
    }
    if (gesture.moved) {
      azimuth -= dx * 0.006;
      pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, pitch + dy * 0.005));
    }
  }

  function onPointerUp(event: PointerEvent): void {
    const multiTouch = activePointers.size > 1;
    activePointers.delete(event.pointerId);
    clearLongTimer();
    const current = gesture;
    gesture = null;
    if (multiTouch) {
      return;
    }
    if (!current || current.pointerId !== event.pointerId) {
      return;
    }
    if (current.moved || current.longFired) {
      return;
    }
    const hit = pickEntity(event) ?? current.hit;
    if (!hit) {
      callbacks.onSelect(null);
      callbacks.onBackgroundTap();
      return;
    }
    callbacks.onSelect(hit);
    handleTap(hit);
  }

  function onPointerCancel(event: PointerEvent): void {
    activePointers.delete(event.pointerId);
    clearLongTimer();
    gesture = null;
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    distance = Math.min(120, Math.max(2.5, distance * Math.exp(event.deltaY * 0.001)));
  }

  if (!preview) {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("wheel", onWheel, { passive: false });
  }

  const resizeObserver = new ResizeObserver(() => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width > 0 && height > 0) {
      renderer.setSize(width, height, false);
      composer?.setSize(width, height);
      bloom?.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
  });
  resizeObserver.observe(canvas);

  function easeLights(dt: number): void {
    const factor = 1 - Math.exp(-dt * 6);
    for (const entry of lights) {
      const nextIntensity = entry.light.intensity + (entry.targetIntensity - entry.light.intensity) * factor;
      entry.light.intensity = nextIntensity;
      entry.light.color.lerp(entry.targetColor, factor);
      entry.light.visible = nextIntensity > 0.01;
      const object = deviceObjects.get(entry.entityId);
      if (object) {
        const material = object.halo.material as THREE.SpriteMaterial;
        const targetOpacity = nextIntensity > 0.05
          ? Math.min(0.55, 0.18 + nextIntensity * 0.06)
          : 0;
        material.opacity += (targetOpacity - material.opacity) * factor;
      }
    }
  }

  function updateAnchor(now: number): void {
    if (preview) {
      return;
    }
    if (now - lastAnchorAt < ANCHOR_INTERVAL) {
      return;
    }
    lastAnchorAt = now;
    const object = anchorTargetId ? deviceObjects.get(anchorTargetId) : null;
    if (!anchorTargetId || !object) {
      if (lastAnchor !== null) {
        lastAnchor = null;
        callbacks.onAnchor(null);
      }
      return;
    }
    const projected = object.position.clone();
    projected.y += 0.2;
    projected.project(camera);
    const rect = canvas.getBoundingClientRect();
    const next = {
      x: (projected.x * 0.5 + 0.5) * rect.width,
      y: (-projected.y * 0.5 + 0.5) * rect.height,
      radius: 26
    };
    if (!lastAnchor || Math.abs(lastAnchor.x - next.x) > 1 || Math.abs(lastAnchor.y - next.y) > 1) {
      lastAnchor = next;
      callbacks.onAnchor(next);
    }
  }

  function animate(now: number): void {
    if (disposed) {
      return;
    }
    frameHandle = window.requestAnimationFrame(animate);
    const dt = lastFrame === 0 ? 0.016 : Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    applyCamera();
    easeLights(dt);
    updateAnchor(now);
    try {
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    } catch (error) {
      // 着色器/浮点纹理在个别移动端 GPU 上可能初始化失败，交给上层回退 SVG。
      disposed = true;
      window.cancelAnimationFrame(frameHandle);
      callbacks.onError?.(error);
    }
  }

  frameModel(true);
  buildShell();
  buildDevices();
  applyTheme();
  applyCamera();
  frameHandle = window.requestAnimationFrame(animate);

  const visibilityHandler = (): void => {
    if (document.visibilityState === "visible") {
      lastFrame = 0;
    }
  };
  document.addEventListener("visibilitychange", visibilityHandler);

  return {
    setModel(next: SceneModel): void {
      const previousSpan = houseSpan();
      model = next;
      entityMap = new Map(entities.map((entity) => [entity.id, entity]));
      const spanChanged = Math.abs(houseSpan() - previousSpan) > previousSpan * 0.12;
      frameModel(spanChanged);
      buildShell();
      buildDevices();
      applyTheme();
    },
    setEntities(next: Entity[]): void {
      entities = next;
      applyEntities();
      renderer.shadowMap.needsUpdate = true;
    },
    setSelected(entityId: string | null): void {
      if (selectedId === entityId) {
        return;
      }
      selectedId = entityId;
      applySelection();
      lastAnchor = null;
    },
    setAnchorTarget(entityId: string | null): void {
      if (anchorTargetId === entityId) {
        return;
      }
      anchorTargetId = entityId;
      lastAnchor = null;
    },
    dispose(): void {
      disposed = true;
      window.cancelAnimationFrame(frameHandle);
      clearTapTimer();
      clearLongTimer();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", visibilityHandler);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("wheel", onWheel);
      disposeObject(shellGroup);
      shellWallGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
        }
      });
      shellWallGroup.clear();
      for (const material of materialCache.values()) {
        material.dispose();
      }
      materialCache.clear();
      disposeObject(furnitureGroup);
      disposeObject(deviceGroup);
      disposeObject(lightGroup);
      haloTexture.dispose();
      environmentMap?.dispose();
      composer?.dispose();
      renderer.dispose();
    }
  };
}
