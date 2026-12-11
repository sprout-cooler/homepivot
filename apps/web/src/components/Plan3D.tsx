import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../../../../packages/shared/src/index";
import {
  buildPlan3D,
  type Plan3DDevice,
  type Plan3DLayoutInput
} from "../plan-3d";
import {
  COMPASS_LABELS,
  applyOptimistic,
  climateCapabilities,
  colorTempRange,
  currentBrightnessPercent,
  hasDirectionalWind,
  supportsBrightness,
  toggleCommand,
  windOptions,
  type CommandDraft
} from "../device-control";
import { computePanelPlacement, type PanelPlacement } from "../panel-placement";

export interface CommandResult {
  status: string;
  detail: string;
}

interface Plan3DProps {
  layout: Plan3DLayoutInput;
  entities: Entity[];
  isAdmin: boolean;
  onCommand: (entityId: string, action: string, params: Record<string, unknown>) => Promise<CommandResult>;
  onMessage: (text: string) => void;
}

const SINGLE_CLICK_DELAY = 280;
const LONG_PRESS_DELAY = 450;
const MOVE_THRESHOLD = 8;
/** 触屏最小命中半径（屏幕像素），保证 44px 以上的可点区域。 */
const TOUCH_HIT_RADIUS = 24;
const DEFAULT_PANEL_SIZE = { width: 286, height: 260 };

function formatArea(area: number | null): string {
  return area === null ? "未标定" : `${area.toFixed(1)} m²`;
}

const stateLabels: Record<string, string> = {
  on: "开启",
  off: "关闭",
  open: "打开",
  closed: "关闭",
  opening: "打开中",
  closing: "关闭中",
  unavailable: "离线",
  unknown: "未知",
  heat: "制热",
  cool: "制冷",
  auto: "自动",
  heat_cool: "自动",
  dry: "除湿",
  fan_only: "送风"
};

const domainLabels: Record<string, string> = {
  light: "灯光",
  fan: "风扇",
  cover: "窗帘",
  climate: "温控",
  switch: "开关",
  sensor: "传感器",
  lock: "门锁"
};

function stateText(entity: Entity): string {
  return stateLabels[entity.state.toLowerCase()] ?? entity.state;
}

function isControllable(entity: Entity): boolean {
  return entity.domain === "light" || entity.domain === "fan" || entity.domain === "cover" || entity.domain === "climate";
}

interface GestureState {
  entityId: string;
  startX: number;
  startY: number;
  moved: boolean;
  longFired: boolean;
  longTimer: number | null;
}

export function Plan3D({ layout, entities, isAdmin, onCommand, onMessage }: Plan3DProps) {
  const scene = useMemo(() => buildPlan3D(layout), [layout]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, Entity>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [overlay, setOverlay] = useState<PanelPlacement | null>(null);
  const [compact, setCompact] = useState(false);
  const [panelSize, setPanelSize] = useState(DEFAULT_PANEL_SIZE);
  const [unitsPerPixel, setUnitsPerPixel] = useState(1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const pendingRef = useRef<Record<string, boolean>>({});
  const clickTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);

  const displayEntities = useMemo(
    () => entities.map((entity) => optimistic[entity.id] ?? entity),
    [entities, optimistic]
  );
  const byId = useMemo(() => new Map(displayEntities.map((entity) => [entity.id, entity])), [displayEntities]);
  const panelEntity = panelId ? byId.get(panelId) ?? null : null;

  // 实时状态到达后清掉已完成动作的乐观值；仍在请求中的设备保留本地预期。
  useEffect(() => {
    setOptimistic((current) => {
      const next: Record<string, Entity> = {};
      for (const [id, value] of Object.entries(current)) {
        if (pendingRef.current[id]) {
          next[id] = value;
        }
      }
      return next;
    });
  }, [entities]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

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

  useEffect(() => {
    if (!panelId) {
      setOverlay(null);
      return;
    }
    if (!byId.has(panelId)) {
      setPanelId(null);
    }
  }, [byId, panelId]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const viewWidth = Number(scene.viewBox.split(" ")[2]) || 1;
    const updateSize = (): void => {
      setCompact(container.clientWidth < 640);
      // viewBox 单位 / 屏幕像素：用于把触屏命中半径换算成真实像素。
      setUnitsPerPixel(viewWidth / Math.max(1, container.clientWidth));
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [scene.viewBox]);

  useLayoutEffect(() => {
    const node = panelRef.current;
    if (!node || compact) {
      return;
    }
    const update = (): void => {
      const width = node.offsetWidth;
      const height = node.offsetHeight;
      if (width > 0 && height > 0) {
        setPanelSize((current) => (current.width === width && current.height === height ? current : { width, height }));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [compact, panelId]);

  const positionPanel = useCallback(() => {
    const svg = svgRef.current;
    const container = containerRef.current;
    if (!svg || !container || !panelId) {
      setOverlay(null);
      return;
    }
    const device = scene.devices.find((item) => item.entityId === panelId);
    if (!device) {
      setOverlay(null);
      return;
    }
    const matrix = svg.getScreenCTM();
    if (!matrix) {
      return;
    }
    const point = svg.createSVGPoint();
    point.x = device.tip.x;
    point.y = device.tip.y;
    const screen = point.matrixTransform(matrix);
    const rect = container.getBoundingClientRect();
    const scale = unitsPerPixel > 0 ? unitsPerPixel : 1;
    const placement = computePanelPlacement({
      anchor: { x: screen.x - rect.left, y: screen.y - rect.top },
      anchorRadius: device.haloRadius / scale,
      container: { width: container.clientWidth, height: container.clientHeight },
      panel: panelSize,
      maxHeight: Math.max(180, container.clientHeight * 0.62)
    });
    setOverlay(placement);
  }, [panelId, scene, panelSize, unitsPerPixel]);

  useLayoutEffect(() => {
    positionPanel();
  }, [positionPanel, compact]);
  useEffect(() => {
    if (!panelId) {
      return;
    }
    const handler = (): void => positionPanel();
    window.addEventListener("resize", handler);
    window.addEventListener("scroll", handler, true);
    return () => {
      window.removeEventListener("resize", handler);
      window.removeEventListener("scroll", handler, true);
    };
  }, [panelId, positionPanel]);

  function openPanel(entityId: string): void {
    setSelectedId(entityId);
    setPanelId(entityId);
    lastTapRef.current = null;
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  }

  function closePanel(): void {
    setPanelId(null);
    setOverlay(null);
  }

  async function send(entity: Entity, command: CommandDraft): Promise<void> {
    if (!isAdmin) {
      onMessage("只读权限：无法控制设备");
      return;
    }
    setPending((current) => ({ ...current, [entity.id]: true }));
    pendingRef.current = { ...pendingRef.current, [entity.id]: true };
    setOptimistic((current) => ({
      ...current,
      [entity.id]: applyOptimistic(entity, command.action, command.params)
    }));
    try {
      const result = await onCommand(entity.id, command.action, command.params);
      if (result.status === "confirmed" || result.status === "accepted") {
        onMessage(`${entity.name}：${result.detail || result.status}`);
      } else {
        setOptimistic((current) => {
          const next = { ...current };
          delete next[entity.id];
          return next;
        });
        onMessage(`${entity.name}：${result.detail || result.status}`);
      }
    } catch (error) {
      setOptimistic((current) => {
        const next = { ...current };
        delete next[entity.id];
        return next;
      });
      onMessage(error instanceof Error ? error.message : "控制失败");
    } finally {
      setPending((current) => {
        const next = { ...current };
        delete next[entity.id];
        return next;
      });
      const nextPending = { ...pendingRef.current };
      delete nextPending[entity.id];
      pendingRef.current = nextPending;
    }
  }

  function toggleDevice(entity: Entity): void {
    const command = toggleCommand(entity);
    if (!command) {
      openPanel(entity.id);
      return;
    }
    void send(entity, command);
  }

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
        openPanel(device.entityId);
      }, LONG_PRESS_DELAY);
    }
    gestureRef.current = gesture;
    setSelectedId(device.entityId);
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
    const entity = byId.get(gesture.entityId);
    if (!entity) {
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
      openPanel(entity.id);
      return;
    }
    lastTapRef.current = { id: gesture.entityId, at: now };
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      lastTapRef.current = null;
      toggleDevice(entity);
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

  function action(entity: Entity, actionName: string, params: Record<string, unknown> = {}): void {
    void send(entity, { action: actionName, params });
  }

  return (
    <div className="plan-3d-shell" ref={containerRef}>
      {scene.warnings.length > 0 && (
        <div className="plan-3d-warnings" role="status">
          {scene.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
      <svg
        ref={svgRef}
        className="plan-canvas plan-3d-canvas"
        viewBox={scene.viewBox}
        width="100%"
        role="img"
        aria-label="3D 户型视图"
        onPointerDown={() => {
          setSelectedId(null);
        }}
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
            const hitRadius = Math.max(device.hitRadius, TOUCH_HIT_RADIUS * unitsPerPixel);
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
                    openPanel(device.entityId);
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
                  r={hitRadius}
                />
                <text
                  className="device-3d-label"
                  x={device.labelSide === "right" ? device.label.x : device.label.x}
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

      {scene.denseLabels > 0 && (
        <p className="plan-3d-dense-note">
          设备较密集，{scene.denseLabels} 个标签改为悬停或选中时显示；触屏长按设备即可查看名称与面板。
        </p>
      )}

      {panelEntity && (
        <div
          ref={panelRef}
          className={`device-panel${compact ? " drawer" : ""}${overlay ? ` side-${overlay.side}` : ""}`}
          style={compact || !overlay ? undefined : { left: overlay.left, top: overlay.top }}
          role="dialog"
          aria-label={`${panelEntity.name} 调控面板`}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {!compact && overlay?.arrow && (
            <span
              className={`device-panel-arrow ${overlay.side}`}
              style={{ left: overlay.arrow.x, top: overlay.arrow.y }}
              aria-hidden="true"
            />
          )}
          <div className="device-panel-head">
            <div>
              <strong>{panelEntity.name}</strong>
              <span className="muted small">
                {domainLabels[panelEntity.domain] ?? panelEntity.domain} · {stateText(panelEntity)}
              </span>
            </div>
            <button className="device-panel-close" aria-label="关闭面板" onClick={closePanel}>
              ×
            </button>
          </div>
          <DeviceControls
            entity={panelEntity}
            isAdmin={isAdmin}
            pending={Boolean(pending[panelEntity.id])}
            compact={compact}
            onAction={(actionName, params) => action(panelEntity, actionName, params)}
          />
        </div>
      )}
    </div>
  );
}

interface DeviceControlsProps {
  entity: Entity;
  isAdmin: boolean;
  pending: boolean;
  compact: boolean;
  onAction: (action: string, params: Record<string, unknown>) => void;
}

function DeviceControls({ entity, isAdmin, pending, compact, onAction }: DeviceControlsProps) {
  const disabled = !isAdmin || pending;
  if (!isControllable(entity)) {
    return <p className="muted small">该实体为只读类型，仅展示状态。</p>;
  }
  if (entity.domain === "light") {
    return <LightControls entity={entity} disabled={disabled} onAction={onAction} />;
  }
  if (entity.domain === "climate") {
    return <ClimateControls entity={entity} disabled={disabled} compact={compact} onAction={onAction} />;
  }
  if (entity.domain === "fan") {
    const percentage = typeof entity.attributes.percentage === "number" ? entity.attributes.percentage : 0;
    return (
      <div className="device-panel-body">
        <div className="device-panel-actions">
          <button
            className="btn ghost small"
            disabled={disabled}
            onClick={() => onAction(entity.state === "on" ? "fan.turn_off" : "fan.turn_on", {})}
          >
            {entity.state === "on" ? "关闭" : "开启"}
          </button>
        </div>
        <FanSlider percentage={percentage} disabled={disabled} onAction={onAction} />
      </div>
    );
  }
  return (
    <div className="device-panel-body">
      <div className="device-panel-actions">
        <button className="btn ghost small" disabled={disabled} onClick={() => onAction("cover.open_cover", {})}>
          打开
        </button>
        <button className="btn ghost small" disabled={disabled} onClick={() => onAction("cover.close_cover", {})}>
          关闭
        </button>
      </div>
    </div>
  );
}

function LightControls({ entity, disabled, onAction }: {
  entity: Entity;
  disabled: boolean;
  onAction: DeviceControlsProps["onAction"];
}) {
  const brightnessSupported = supportsBrightness(entity);
  const temp = colorTempRange(entity);
  const [brightness, setBrightness] = useState(currentBrightnessPercent(entity));
  const [kelvin, setKelvin] = useState(temp?.current ?? 4000);

  useEffect(() => {
    setBrightness(currentBrightnessPercent(entity));
  }, [entity.id, entity.state, entity.attributes.brightness]);

  useEffect(() => {
    if (temp) {
      setKelvin(temp.current);
    }
  }, [entity.id, temp?.current]);

  return (
    <div className="device-panel-body">
      <div className="device-panel-actions">
        <button
          className="btn ghost small"
          disabled={disabled}
          onClick={() => onAction(entity.state === "on" ? "light.turn_off" : "light.turn_on", {})}
        >
          {entity.state === "on" ? "关灯" : "开灯"}
        </button>
      </div>
      <label className={brightnessSupported ? "panel-slider" : "panel-slider disabled"}>
        <span>亮度 {brightness}%</span>
        <input
          type="range"
          min={1}
          max={100}
          step={1}
          value={brightness}
          disabled={disabled || !brightnessSupported}
          onChange={(event) => setBrightness(Number(event.target.value))}
          onPointerUp={(event) => onAction("light.turn_on", { brightness_pct: Number(event.currentTarget.value) })}
          onKeyUp={(event) => onAction("light.turn_on", { brightness_pct: Number(event.currentTarget.value) })}
        />
        {!brightnessSupported && <em>该灯具未声明亮度能力</em>}
      </label>
      {temp ? (
        <label className="panel-slider">
          <span>色温 {kelvin} K</span>
          <input
            type="range"
            min={temp.min}
            max={temp.max}
            step={100}
            value={kelvin}
            disabled={disabled}
            onChange={(event) => setKelvin(Number(event.target.value))}
            onPointerUp={(event) => onAction("light.turn_on", { color_temp_kelvin: Number(event.currentTarget.value) })}
            onKeyUp={(event) => onAction("light.turn_on", { color_temp_kelvin: Number(event.currentTarget.value) })}
          />
          <span className="panel-range-hint">
            暖 {temp.min}K · 冷 {temp.max}K
          </span>
        </label>
      ) : (
        <p className="muted small">该灯具未声明色温调节能力。</p>
      )}
    </div>
  );
}

function FanSlider({ percentage, disabled, onAction }: {
  percentage: number;
  disabled: boolean;
  onAction: DeviceControlsProps["onAction"];
}) {
  const [value, setValue] = useState(percentage);
  useEffect(() => {
    setValue(percentage);
  }, [percentage]);
  return (
    <label className="panel-slider">
      <span>风速 {value}%</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(event) => setValue(Number(event.target.value))}
        onPointerUp={(event) => onAction("fan.set_percentage", { percentage: Number(event.currentTarget.value) })}
        onKeyUp={(event) => onAction("fan.set_percentage", { percentage: Number(event.currentTarget.value) })}
      />
    </label>
  );
}

function ClimateControls({ entity, disabled, compact, onAction }: {
  entity: Entity;
  disabled: boolean;
  compact: boolean;
  onAction: DeviceControlsProps["onAction"];
}) {
  const caps = climateCapabilities(entity);
  const [target, setTarget] = useState(caps.targetTemp);
  const wind = windOptions(entity);
  const directional = hasDirectionalWind(wind);
  const plainWind = wind.filter((option) => option.angle === null);

  useEffect(() => {
    setTarget(caps.targetTemp);
  }, [entity.id, caps.targetTemp]);

  return (
    <div className="device-panel-body">
      {caps.currentTemp !== null && (
        <p className="panel-current">
          当前温度 <strong>{caps.currentTemp.toFixed(1)}°C</strong>
        </p>
      )}
      <label className="panel-slider">
        <span>目标温度 {target.toFixed(1)}°C</span>
        <input
          type="range"
          min={caps.minTemp}
          max={caps.maxTemp}
          step={caps.step}
          value={target}
          disabled={disabled}
          onChange={(event) => setTarget(Number(event.target.value))}
          onPointerUp={(event) => onAction("climate.set_temperature", { temperature: Number(event.currentTarget.value) })}
          onKeyUp={(event) => onAction("climate.set_temperature", { temperature: Number(event.currentTarget.value) })}
        />
      </label>
      {caps.hvacModes.length > 0 && (
        <div className="panel-group">
          <span className="panel-group-label">模式</span>
          <div className="panel-chips">
            {caps.hvacModes.map((mode) => (
              <button
                key={mode}
                className={mode === caps.hvacMode ? "chip active" : "chip"}
                disabled={disabled}
                aria-pressed={mode === caps.hvacMode}
                onClick={() => onAction("climate.set_hvac_mode", { hvac_mode: mode })}
              >
                {stateLabels[mode.toLowerCase()] ?? mode}
              </button>
            ))}
          </div>
        </div>
      )}
      {caps.fanModes.length > 0 && (
        <div className="panel-group">
          <span className="panel-group-label">风速</span>
          <div className="panel-chips">
            {caps.fanModes.map((mode) => (
              <button
                key={mode}
                className={mode === caps.fanMode ? "chip active" : "chip"}
                disabled={disabled}
                aria-pressed={mode === caps.fanMode}
                onClick={() => onAction("climate.set_fan_mode", { fan_mode: mode })}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      )}
      {wind.length > 0 ? (
        <div className="panel-group">
          <span className="panel-group-label">风向 · {wind.find((option) => option.id === caps.swingMode)?.label ?? "未设置"}</span>
          {directional ? (
            <div className={compact ? "wind-grid" : "wind-compass"}>
              {compact
                ? [...wind].sort((left, right) => (left.angle ?? 360) - (right.angle ?? 360)).map((option) => (
                  <button
                    key={option.id}
                    className={option.id === caps.swingMode ? "wind-sector active" : "wind-sector"}
                    disabled={disabled}
                    aria-pressed={option.id === caps.swingMode}
                    onClick={() => onAction("climate.set_swing_mode", { swing_mode: option.id })}
                  >
                    <b>{option.angle === null ? "·" : COMPASS_LABELS[(option.angle / 45) % 8]}</b>
                    <span>{option.label}</span>
                  </button>
                ))
                : COMPASS_LABELS.map((label, index) => {
                  const angle = index * 45;
                  const option = wind.find((item) => item.angle === angle);
                  const position = [
                    [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0], [0, 0]
                  ][index];
                  return (
                    <button
                      key={label}
                      className={`wind-sector${option && option.id === caps.swingMode ? " active" : ""}`}
                      style={{ gridRow: position[0] + 1, gridColumn: position[1] + 1 }}
                      disabled={disabled || !option}
                      aria-pressed={Boolean(option) && option?.id === caps.swingMode}
                      aria-label={option?.label ?? `${label} 方向不支持`}
                      onClick={() => option && onAction("climate.set_swing_mode", { swing_mode: option.id })}
                    >
                      <b>{label}</b>
                    </button>
                  );
                })}
              {!compact && <span className="wind-center">{wind.find((option) => option.id === caps.swingMode)?.label ?? "风向"}</span>}
            </div>
          ) : (
            <div className="panel-chips">
              {wind.map((option) => (
                <button
                  key={option.id}
                  className={option.id === caps.swingMode ? "chip active" : "chip"}
                  disabled={disabled}
                  aria-pressed={option.id === caps.swingMode}
                  onClick={() => onAction("climate.set_swing_mode", { swing_mode: option.id })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          {directional && plainWind.length > 0 && (
            <div className="panel-chips">
              {plainWind.map((option) => (
                <button
                  key={option.id}
                  className={option.id === caps.swingMode ? "chip active" : "chip"}
                  disabled={disabled}
                  aria-pressed={option.id === caps.swingMode}
                  onClick={() => onAction("climate.set_swing_mode", { swing_mode: option.id })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          <em className="panel-note">风向按钮对应设备实际暴露的模式；设备未声明的方向保持禁用，不会伪造角度。</em>
        </div>
      ) : (
        <p className="muted small">该温控设备未暴露风向模式。</p>
      )}
    </div>
  );
}
