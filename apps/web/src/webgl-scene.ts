import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Entity } from "../../../packages/shared/src/index";
import {
  wallPanelsFor,
  wallPointAt,
  wallVisibleHeight,
  type SceneModel,
  type ScenePoint,
  type SceneWall
} from "./scene-model";
import { MAX_SHADOW_LIGHTS, deviceLightTarget, kelvinToRgb } from "./lighting";

/**
 * WebGL 娃娃屋预览（three.js）。
 *
 * 几何全部来自 SceneModel，本模块只做三件事：
 * 1. 把墙板/地面/门窗挤出成网格，按相机方位做剖切；
 * 2. 每台可控设备挂一盏真实光源，亮度/色温随实体状态缓动，最多 4 盏投影；
 * 3. 轨道相机、raycast 拾取与设备锚点投影，交互语义与 SVG 回退视图一致。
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
  orb: THREE.Mesh;
  hit: THREE.Mesh;
  label: THREE.Sprite;
  labelName: string;
  position: THREE.Vector3;
  material: THREE.MeshStandardMaterial;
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
      map?.dispose();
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
    context.font = "600 48px system-ui, -apple-system, 'Segoe UI', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = "rgba(0, 0, 0, 0.55)";
    context.shadowBlur = 12;
    context.fillStyle = color;
    context.fillText(text.length > 14 ? `${text.slice(0, 13)}…` : text, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createWebGLScene(options: WebGLSceneOptions): WebGLSceneHandle {
  const { canvas, callbacks } = options;
  let model = options.model;
  let entities = options.entities;
  let entityMap = new Map(entities.map((entity) => [entity.id, entity]));
  let selectedId: string | null = null;
  let anchorTargetId: string | null = null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 400);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.55, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const shellGroup = new THREE.Group();
  const deviceGroup = new THREE.Group();
  const lightGroup = new THREE.Group();
  scene.add(shellGroup, deviceGroup, lightGroup);

  const hemisphere = new THREE.HemisphereLight(0xdfe8ff, 0x1a2420, 1.0);
  const keyLight = new THREE.DirectionalLight(0xfff4e4, 2.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0008;
  const fillLight = new THREE.DirectionalLight(0x8fb6ff, 0.6);
  scene.add(hemisphere, keyLight, keyLight.target, fillLight, fillLight.target);

  const groundMaterial = new THREE.MeshStandardMaterial({ color: model.palette.ground, roughness: 1, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 64), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  const deviceObjects = new Map<string, DeviceObject>();
  const lights: LightEntry[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  // 相机状态：方位角、俯仰角、距离；目标点固定在户型中心上方。
  let azimuth = Math.PI / 4;
  let pitch = 0.95;
  let distance = 24;
  let cutawaySector = Number.NaN;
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
    const groundRadius = Math.max(radius * 2.4, 2);
    ground.scale.setScalar(groundRadius);
    ground.position.set(0, -0.02, 0);
    keyLight.position.set(radius * 1.6, Math.max(6, model.wallHeight * model.unitScale * 3.4), radius * 1.1);
    keyLight.target.position.set(0, 0, 0);
    fillLight.position.set(-radius * 1.4, Math.max(3, model.wallHeight * model.unitScale * 1.6), -radius * 1.2);
    fillLight.target.position.set(0, 0, 0);
    keyLight.shadow.camera.left = -radius * 1.6;
    keyLight.shadow.camera.right = radius * 1.6;
    keyLight.shadow.camera.top = radius * 1.6;
    keyLight.shadow.camera.bottom = -radius * 1.6;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = Math.max(20, radius * 8);
    keyLight.shadow.camera.updateProjectionMatrix();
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

  function wallMaterial(wall: SceneWall, visibleHeight: number): THREE.MeshStandardMaterial {
    const palette = model.palette;
    const color = wall.kind === "shared"
      ? palette.wallInterior
      : visibleHeight < wall.height - 0.5
        ? palette.wallCurb
        : palette.wallExterior;
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.86,
      metalness: 0.04,
      side: THREE.DoubleSide
    });
  }

  function addWall(wall: SceneWall, visibleHeight: number): void {
    const thickness = Math.max(0.02, model.wallThickness * model.unitScale);
    const panels = wallPanelsFor(wall, visibleHeight);
    const material = wallMaterial(wall, visibleHeight);
    const rotation = -Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
    for (const panel of panels) {
      const length = Math.max(0.01, (panel.u1 - panel.u0) * model.unitScale);
      const height = Math.max(0.01, (panel.z1 - panel.z0) * model.unitScale);
      const center = wallPointAt(wall, (panel.u0 + panel.u1) / 2, 0);
      const world = toWorld(center.x, center.y);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, height, thickness), material);
      mesh.position.set(world.x, (panel.z0 + panel.z1) / 2 * model.unitScale, world.z);
      mesh.rotation.y = rotation;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      shellGroup.add(mesh);
    }
  }

  function addFloor(outline: ScenePoint[], index: number): void {
    if (outline.length < 3) {
      return;
    }
    const shape = new THREE.Shape();
    outline.forEach((point, pointIndex) => {
      const world = toWorld(point.x, point.y);
      if (pointIndex === 0) {
        shape.moveTo(world.x, world.z);
      } else {
        shape.lineTo(world.x, world.z);
      }
    });
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(Math.PI / 2);
    const color = new THREE.Color(model.palette.floor);
    if (index % 2 === 1) {
      color.multiplyScalar(0.86);
    }
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.95,
        metalness: 0,
        side: THREE.DoubleSide
      })
    );
    mesh.position.y = 0.012;
    mesh.receiveShadow = true;
    shellGroup.add(mesh);

    // 房间边界单独描边，剖切后仍能一眼分清房间范围。
    const outlineGeometry = new THREE.EdgesGeometry(geometry, 30);
    const line = new THREE.LineSegments(
      outlineGeometry,
      new THREE.LineBasicMaterial({ color: model.palette.floorEdge, transparent: true, opacity: 0.55 })
    );
    line.position.y = 0.016;
    shellGroup.add(line);
  }

  function addOpenings(wall: SceneWall, visibleHeight: number): void {
    const rotation = -Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
    const thickness = Math.max(0.02, model.wallThickness * model.unitScale);
    for (const opening of wall.openings) {
      const sill = Math.min(opening.sill, visibleHeight);
      const head = Math.min(opening.head, visibleHeight);
      if (head - sill < 0.5 || sill >= visibleHeight - 0.5) {
        continue;
      }
      const width = Math.max(0.01, (opening.u1 - opening.u0) * model.unitScale);
      const height = Math.max(0.01, (head - sill) * model.unitScale);
      const center = wallPointAt(wall, (opening.u0 + opening.u1) / 2, 0);
      const world = toWorld(center.x, center.y);
      if (opening.kind === "door") {
        const leaf = new THREE.Mesh(
          new THREE.BoxGeometry(width * 0.94, height * 0.98, Math.max(0.02, thickness * 0.3)),
          new THREE.MeshStandardMaterial({ color: model.palette.door, roughness: 0.6, metalness: 0.1 })
        );
        leaf.position.set(world.x, ((sill + head) / 2) * model.unitScale, world.z);
        leaf.rotation.y = rotation;
        leaf.castShadow = true;
        shellGroup.add(leaf);
        continue;
      }
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, Math.max(0.012, thickness * 0.16)),
        new THREE.MeshPhysicalMaterial({
          color: model.palette.glass,
          transparent: true,
          opacity: model.theme === "light" ? 0.46 : 0.34,
          roughness: 0.08,
          metalness: 0,
          side: THREE.DoubleSide
        })
      );
      glass.position.set(world.x, ((sill + head) / 2) * model.unitScale, world.z);
      glass.rotation.y = rotation;
      shellGroup.add(glass);
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(glass.geometry),
        new THREE.LineBasicMaterial({ color: model.palette.frame, transparent: true, opacity: 0.7 })
      );
      frame.position.copy(glass.position);
      frame.rotation.copy(glass.rotation);
      shellGroup.add(frame);
    }
  }

  function buildShell(): void {
    disposeObject(shellGroup);
    shellGroup.clear();
    for (const [index, room] of model.rooms.entries()) {
      addFloor(room.outline, index);
    }
    for (const wall of model.walls) {
      const visibleHeight = wallVisibleHeight(wall, model.cutaway);
      addWall(wall, visibleHeight);
      addOpenings(wall, visibleHeight);
    }
    renderer.shadowMap.needsUpdate = true;
  }

  function buildDevices(): void {
    disposeObject(deviceGroup);
    deviceGroup.clear();
    disposeObject(lightGroup);
    lightGroup.clear();
    deviceObjects.clear();
    lights.length = 0;
    hitMeshes.length = 0;

    const orbRadius = Math.max(0.09, model.wallThickness * model.unitScale);
    const lightDistance = Math.max(4, model.wallHeight * model.unitScale * 2.6);
    for (const device of model.devices) {
      const world = toWorld(device.x, device.y);
      const entity = entityMap.get(device.entityId);
      const name = entity?.name ?? device.entityId;
      const stemHeight = Math.max(0.2, device.height * model.unitScale);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, stemHeight, 8),
        new THREE.MeshBasicMaterial({ color: model.palette.device, transparent: true, opacity: 0.35 })
      );
      stem.position.set(world.x, stemHeight / 2, world.z);
      deviceGroup.add(stem);

      const material = new THREE.MeshStandardMaterial({
        color: model.palette.device,
        emissive: model.palette.device,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.15
      });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(orbRadius, 20, 14), material);
      orb.position.set(world.x, stemHeight, world.z);
      orb.castShadow = false;
      deviceGroup.add(orb);

      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(0.35, orbRadius * 2.6), 10, 8),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      hit.position.copy(orb.position);
      hit.userData.entityId = device.entityId;
      deviceGroup.add(hit);
      hitMeshes.push(hit);

      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeLabelTexture(name, model.palette.label),
        transparent: true,
        depthWrite: false
      }));
      label.position.set(world.x, stemHeight + orbRadius * 2.2, world.z);
      label.scale.set(1.05, 0.26, 1);
      label.renderOrder = 10;
      deviceGroup.add(label);

      const solid = new THREE.Vector3(world.x, stemHeight, world.z);
      deviceObjects.set(device.entityId, {
        entityId: device.entityId,
        orb,
        hit,
        label,
        labelName: name,
        position: solid,
        material
      });

      const light = new THREE.PointLight(0xffd9a8, 0, lightDistance, 2);
      light.position.copy(solid);
      light.castShadow = false;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.0015;
      lightGroup.add(light);
      lights.push({
        entityId: device.entityId,
        light,
        targetIntensity: 0,
        targetColor: new THREE.Color(0xffd9a8),
        world: solid.clone()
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
        entry.targetIntensity = entity.domain === "light"
          ? 1.2 + target.intensity * 4.2
          : 0.45 + target.intensity * 1.1;
        active.push(entry);
        object.material.color.set(model.palette.deviceActive);
        object.material.emissive.set(model.palette.deviceActive);
        object.material.emissiveIntensity = 0.65;
      } else {
        entry.targetIntensity = 0;
        object.material.color.set(model.palette.device);
        object.material.emissive.set(model.palette.device);
        object.material.emissiveIntensity = 0.22;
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
      object.orb.scale.setScalar(selected ? 1.45 : 1);
      object.hit.scale.setScalar(selected ? 1.2 : 1);
      if (!entityMap.has(entityId)) {
        continue;
      }
      const active = object.material.emissiveIntensity > 0.7;
      object.material.emissive.set(selected ? model.palette.deviceActive : (active ? model.palette.deviceActive : model.palette.device));
    }
  }

  function applyTheme(): void {
    const palette = model.palette;
    scene.background = new THREE.Color(palette.background);
    renderer.setClearColor(palette.background, 1);
    groundMaterial.color.set(palette.ground);
    hemisphere.color.set(model.theme === "light" ? 0xfdfbf6 : 0xdfe8ff);
    hemisphere.groundColor.set(palette.ground);
    hemisphere.intensity = model.theme === "light" ? 1.1 : 1.0;
    keyLight.intensity = model.theme === "light" ? 1.55 : 2.2;
    fillLight.intensity = model.theme === "light" ? 0.4 : 0.6;
    renderer.toneMappingExposure = model.theme === "light" ? 1.0 : 1.15;
    bloom.strength = model.theme === "light" ? 0.1 : 0.26;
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
        canvas.style.cursor = pickEntity(event) ? "pointer" : "grab";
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

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const resizeObserver = new ResizeObserver(() => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width > 0 && height > 0) {
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
      bloom.setSize(width, height);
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
    }
  }

  function updateAnchor(now: number): void {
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
    const sector = Math.round(azimuth / (Math.PI / 4));
    if (sector !== cutawaySector) {
      cutawaySector = sector;
      model = {
        ...model,
        cutaway: {
          ...model.cutaway,
          cameraDir: { x: Math.sin(azimuth), y: Math.cos(azimuth) }
        }
      };
      buildShell();
    }
    applyCamera();
    easeLights(dt);
    updateAnchor(now);
    try {
      composer.render();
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
      cutawaySector = Number.NaN;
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
      disposeObject(deviceGroup);
      disposeObject(lightGroup);
      disposeObject(ground);
      composer.dispose();
      renderer.dispose();
    }
  };
}
