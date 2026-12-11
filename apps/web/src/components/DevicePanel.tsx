import { useEffect, useState } from "react";
import type { Entity } from "../../../../packages/shared/src/index";
import {
  COMPASS_LABELS,
  climateCapabilities,
  colorTempRange,
  currentBrightnessPercent,
  hasDirectionalWind,
  supportsBrightness,
  windOptions
} from "../device-control";
import { domainLabels, isControllable, stateLabels, stateText } from "../device-presentation";
import type { PanelPlacement } from "../panel-placement";

/**
 * 设备调控面板：SVG 轴测视图与 WebGL 预览共用。
 * 定位与避让由外层容器计算，面板自身只负责内容与关闭。
 */

interface DevicePanelProps {
  entity: Entity;
  isAdmin: boolean;
  pending: boolean;
  compact: boolean;
  overlay: PanelPlacement | null;
  panelRef: React.RefObject<HTMLDivElement>;
  onClose: () => void;
  onAction: (action: string, params: Record<string, unknown>) => void;
  /** 管理员可从面板里把设备落点从布局移除；二次确认由调用方负责。 */
  onRemove?: () => void;
}

export function DevicePanel({
  entity,
  isAdmin,
  pending,
  compact,
  overlay,
  panelRef,
  onClose,
  onAction,
  onRemove
}: DevicePanelProps) {
  return (
    <div
      ref={panelRef}
      className={`device-panel${compact ? " drawer" : ""}${overlay ? ` side-${overlay.side}` : ""}`}
      style={compact || !overlay ? undefined : { left: overlay.left, top: overlay.top }}
      role="dialog"
      aria-label={`${entity.name} 调控面板`}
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
          <strong>{entity.name}</strong>
          <span className="muted small">
            {domainLabels[entity.domain] ?? entity.domain} · {stateText(entity)}
          </span>
        </div>
        <button className="device-panel-close" aria-label="关闭面板" onClick={onClose}>
          ×
        </button>
      </div>
      <DeviceControls
        entity={entity}
        isAdmin={isAdmin}
        pending={pending}
        compact={compact}
        onAction={onAction}
      />
      {isAdmin && onRemove && (
        <div className="device-panel-actions">
          <button className="btn ghost small danger" onClick={onRemove}>
            从布局移除设备落点
          </button>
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
