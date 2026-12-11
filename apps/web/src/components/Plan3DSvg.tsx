import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../../../../packages/shared/src/index";
import type { Plan3DDevice, Plan3DScene } from "../plan-3d";
import { stateText } from "../device-presentation";

/**
 * SVG 轴测回退视图。
 *
 * 手势与 WebGL 预览保持一致：单击开关、双击或长按打开面板；
 * 这里只负责 SVG 交互与设备锚点上报，面板定位由外层容器统一避让。
 */

export interface SceneAnchor {
  x: number;
  y: number;
  radius: number;
}

interface Plan3DSvgProps {
  scene: Plan3DScene;
  byId: Map<string, Entity>;
  selectedId: string | null;
  panelId: string | null;
  containerRef: React.RefObject<HTMLDivElement>;
  onSelect: (entityId: string | null) => void;
  onTap: (entityId: string) => void;
  onOpenPanel: (entityId: string) => void;
  onAnchor: (anchor: SceneAnchor | null) => void;
}

const SINGLE_CLICK_DELAY = 280;
const LONG_PRESS_DELAY = 450;
const MOVE_THRESHOLD = 8;
/** 触屏最小命中半径（屏幕像素），保证 44px 以上的可点区域。 */
const TOUCH_HIT_RADIUS = 24;

function formatArea(area: number | null): string {
  return area === null ? "未标定" : `${area.toFixed(1)} m²`;
}

interface GestureState {
  entityId: string;
  startX: number;
  startY: number;
  moved: boolean;
  longFired: boolean;
  longTimer: number | null;
}

export function Plan3DSvg({
  scene,
  byId,
  selectedId,
  panelId,
  containerRef,
  onSelect,
  onTap,
  onOpenPanel,
  onAnchor
}: Plan3DSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const [unitsPerPixel, setUnitsPerPixel] = useState(1);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const viewWidth = Number(scene.viewBox.split(" ")[2]) || 1;
    const updateSize = (): void => {
      setUnitsPerPixel(viewWidth / Math.max(1, container.clientWidth));
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [scene.viewBox, containerRef]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
      const gesture = gestureRef.current;
      if (gesture?.longTimer) {
        window.clearTimeout(gesture.longTimer);
      }
    };
  }, []);

  const updateAnchor = useCallback(() => {
    const svg = svgRef.current;
    const container = containerRef.current;
    if (!svg || !container || !panelId) {
      onAnchor(null);
      return;
    }
    const device = scene.devices.find((item) => item.entityId === panelId);
    const matrix = svg.getScreenCTM();
    if (!device || !matrix) {
      onAnchor(null);
      return;
    }
    const point = svg.createSVGPoint();
    point.x = device.tip.x;
    point.y = device.tip.y;
    const screen = point.matrixTransform(matrix);
    const rect = container.getBoundingClientRect();
    const scale = Math.hypot(matrix.a, matrix.b) || 1;
    onAnchor({
      x: screen.x - rect.left,
      y: screen.y - rect.top,
      radius: device.haloRadius * scale
    });
  }, [containerRef, onAnchor, panelId, scene]);

  useLayoutEffect(() => {
    updateAnchor();
  }, [updateAnchor]);

  useEffect(() => {
    if (!panelId) {
      return;
    }
    const handler = (): void => updateAnchor();
    window.addEventListener("resize", handler);
    window.addEventListener("scroll", handler, true);
    return () => {
      window.removeEventListener("resize", handler);
      window.removeEventListener("scroll", handler, true);
    };
  }, [panelId, updateAnchor]);

  function onDevicePointerDown(event: React.PointerEvent<SVGGElement>, device: Plan3DDevice): void {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.stopPropagation();
    const gesture: GestureState = {
      entityId: device.entityId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      longFired: false,
      longTimer: null
    };
    if (event.pointerType !== "mouse") {
      gesture.longTimer = window.setTimeout(() => {
        gesture.longFired = true;
        // 触屏没有 hover，长按是唯一的「查看看不见的设备」入口，给一次轻震动反馈。
        navigator.vibrate?.(12);
        onOpenPanel(device.entityId);
      }, LONG_PRESS_DELAY);
    }
    gestureRef.current = gesture;
    onSelect(device.entityId);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 某些浏览器在合成事件里不允许捕获，忽略即可。
    }
  }

  function onDevicePointerMove(event: React.PointerEvent<SVGGElement>): void {
    const gesture = gestureRef.current;
    if (!gesture) {
      return;
    }
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > MOVE_THRESHOLD) {
      gesture.moved = true;
      if (gesture.longTimer !== null) {
        window.clearTimeout(gesture.longTimer);
        gesture.longTimer = null;
      }
    }
  }

  function onDevicePointerUp(event: React.PointerEvent<SVGGElement>): void {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) {
      return;
    }
    if (gesture.longTimer !== null) {
      window.clearTimeout(gesture.longTimer);
    }
    if (gesture.longFired || gesture.moved) {
      return;
    }
    if (!byId.has(gesture.entityId)) {
      return;
    }
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.id === gesture.entityId && now - last.at <= SINGLE_CLICK_DELAY) {
      // 双击：取消等待中的单击，直接打开调控面板。
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      lastTapRef.current = null;
      onOpenPanel(gesture.entityId);
      return;
    }
    lastTapRef.current = { id: gesture.entityId, at: now };
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      lastTapRef.current = null;
      onTap(gesture.entityId);
    }, SINGLE_CLICK_DELAY);
    event.stopPropagation();
  }

  function onDevicePointerCancel(): void {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture?.longTimer !== null && gesture?.longTimer !== undefined) {
      window.clearTimeout(gesture.longTimer);
    }
  }

  const hitRadius = useMemo(() => Math.max(0, TOUCH_HIT_RADIUS * unitsPerPixel), [unitsPerPixel]);

  return (
    <svg
      ref={svgRef}
      className="plan-canvas plan-3d-canvas"
      viewBox={scene.viewBox}
      width="100%"
      role="img"
      aria-label="3D 户型视图"
      onPointerDown={() => onSelect(null)}
    >
      {/* 地面、墙面与房间文字纯展示：pointer-events: none，不抢设备命中。 */}
      <g className="plan-3d-faces" aria-hidden="true">
        {scene.faces.map((face) => (
          <polygon key={face.id} className={face.className} points={face.points} />
        ))}
      </g>
      <g className="plan-3d-labels" aria-hidden="true">
        {scene.rooms.map((room) => (
          <g key={room.id} pointerEvents="none">
            <text className="room-3d-label" x={room.label.x} y={room.label.y} textAnchor="middle">
              {room.name}
            </text>
            <text className="room-3d-area" x={room.label.x} y={room.label.y + 18} textAnchor="middle">
              {formatArea(room.areaM2)}
            </text>
          </g>
        ))}
      </g>
      <g className="plan-3d-devices">
        {scene.devices.map((device) => {
          const entity = byId.get(device.entityId);
          const name = entity?.name ?? device.entityId;
          const active = selectedId === device.entityId || panelId === device.entityId;
          const tone = entity ? entity.state.toLowerCase() : "unknown";
          const labelVisible = device.labelMode === "always" || active;
          return (
            <g
              key={device.entityId}
              className={[
                "device-3d",
                active ? "selected" : "",
                tone === "on" || tone === "open" ? "active" : "",
                device.labelMode === "hover" ? "hover-label" : ""
              ].filter(Boolean).join(" ")}
              onPointerDown={(event) => onDevicePointerDown(event, device)}
              onPointerMove={onDevicePointerMove}
              onPointerUp={onDevicePointerUp}
              onPointerCancel={onDevicePointerCancel}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenPanel(device.entityId);
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={`${name}，${entity ? stateText(entity) : "未知状态"}。单击开关，双击或长按打开调控面板`}
            >
              <line
                className="device-3d-stem"
                x1={device.base.x}
                y1={device.base.y}
                x2={device.tip.x}
                y2={device.tip.y}
              />
              <circle className="device-3d-base" cx={device.base.x} cy={device.base.y} r={3} />
              <circle className="device-3d-halo" cx={device.tip.x} cy={device.tip.y} r={device.haloRadius} />
              <circle className="device-3d-core" cx={device.tip.x} cy={device.tip.y} r={device.haloRadius * 0.42} />
              <circle
                className="device-3d-hit"
                cx={device.tip.x}
                cy={device.tip.y}
                r={Math.max(device.hitRadius, hitRadius)}
              />
              <text
                className="device-3d-label"
                x={device.label.x}
                y={device.label.y}
                textAnchor={device.labelSide === "right" ? "start" : "end"}
                opacity={labelVisible ? undefined : 0}
              >
                {name}
              </text>
            </g>
          );
        })}
      </g>
      <g className="plan-3d-unattached" pointerEvents="none">
        {scene.unattached.map((opening) => (
          <g key={opening.id} className={`opening-3d-unattached ${opening.kind}`}>
            <circle cx={opening.point.x} cy={opening.point.y} r={7} />
            <text x={opening.point.x + 11} y={opening.point.y + 4}>
              {opening.kind === "door" ? "未挂载门" : "未挂载窗"}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
