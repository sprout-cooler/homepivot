import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Entity } from "../../../../packages/shared/src/index";
import { buildPlan3D, type Plan3DLayoutInput } from "../plan-3d";
import { buildSceneModel, type SceneModel, type SceneTheme } from "../scene-model";
import { applyOptimistic, toggleCommand, type CommandDraft } from "../device-control";
import { computePanelPlacement, type PanelPlacement } from "../panel-placement";
import {
  detectLowEndDevice,
  detectWebGLSupport,
  readRenderPreference,
  resolveRenderMode,
  writeRenderPreference,
  type RenderMode,
  type RenderPreference
} from "../webgl-support";
import { DevicePanel } from "./DevicePanel";
import { Plan3DSvg, type SceneAnchor } from "./Plan3DSvg";
import { Plan3DWebGL } from "./Plan3DWebGL";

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
  /** 从 3D 里移除设备落点；二次确认与状态更新由外层负责。 */
  onRemoveDevice?: (entityId: string) => void;
}

const DEFAULT_PANEL_SIZE = { width: 286, height: 260 };

type EngineCapability = { webgl: boolean; lowEnd: boolean };

/** 主题切换时让 WebGL 场景跟着换配色；SVG 本身走 CSS 变量。 */
function useSceneTheme(): SceneTheme {
  const [theme, setTheme] = useState<SceneTheme>(() => (
    typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark"
  ));
  useEffect(() => {
    const root = document.documentElement;
    const update = (): void => {
      setTheme(root.dataset.theme === "light" ? "light" : "dark");
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function Plan3D({ layout, entities, isAdmin, onCommand, onMessage, onRemoveDevice }: Plan3DProps) {
  const [cutawayEnabled, setCutawayEnabled] = useState(false);
  const scene = useMemo(() => buildPlan3D(layout, { cutaway: cutawayEnabled }), [layout, cutawayEnabled]);
  const theme = useSceneTheme();
  const model: SceneModel = useMemo(
    () => buildSceneModel(layout, { theme, cutaway: cutawayEnabled }),
    [layout, theme, cutawayEnabled]
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelId, setPanelId] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, Entity>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [overlay, setOverlay] = useState<PanelPlacement | null>(null);
  const [anchor, setAnchor] = useState<SceneAnchor | null>(null);
  const [compact, setCompact] = useState(false);
  const [panelSize, setPanelSize] = useState(DEFAULT_PANEL_SIZE);

  const [preference, setPreference] = useState<RenderPreference>("auto");
  const [capability, setCapability] = useState<EngineCapability | null>(null);
  const [engineFailed, setEngineFailed] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef<Record<string, boolean>>({});

  const engine: RenderMode = capability
    ? engineFailed
      ? "svg"
      : resolveRenderMode({ ...capability, preference })
    : "svg";

  useEffect(() => {
    setPreference(readRenderPreference());
    setCapability({ webgl: detectWebGLSupport(), lowEnd: detectLowEndDevice() });
  }, []);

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
    if (!panelId) {
      setOverlay(null);
      return;
    }
    if (!byId.has(panelId)) {
      setPanelId(null);
    }
  }, [byId, panelId]);

  // 落点被移除后，面板和选中态跟着收起，避免还对着一个不在布局里的设备操作。
  useEffect(() => {
    const placed = new Set(layout.devices.map((device) => device.entityId));
    if (panelId && !placed.has(panelId)) {
      setPanelId(null);
    }
    if (selectedId && !placed.has(selectedId)) {
      setSelectedId(null);
    }
  }, [layout.devices, panelId, selectedId]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const updateSize = (): void => {
      setCompact(container.clientWidth < 640);
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // 选中设备后按 Delete 直接移除落点；确认弹窗由外层提供。
  useEffect(() => {
    if (!onRemoveDevice || !isAdmin) {
      return;
    }
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== "Delete" && event.key !== "Backspace") {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (!selectedId) {
        return;
      }
      event.preventDefault();
      onRemoveDevice(selectedId);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isAdmin, onRemoveDevice, selectedId]);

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

  // 两种渲染都会上报设备在容器内的屏幕锚点，这里统一做面板避让。
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || compact || !panelId || !anchor) {
      setOverlay(null);
      return;
    }
    setOverlay(computePanelPlacement({
      anchor: { x: anchor.x, y: anchor.y },
      anchorRadius: anchor.radius,
      container: { width: container.clientWidth, height: container.clientHeight },
      panel: panelSize,
      maxHeight: Math.max(180, container.clientHeight * 0.62)
    }));
  }, [anchor, compact, panelId, panelSize]);

  useEffect(() => {
    setAnchor(null);
  }, [engine]);

  function openPanel(entityId: string): void {
    setSelectedId(entityId);
    setPanelId(entityId);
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

  function onTap(entityId: string): void {
    const entity = byId.get(entityId);
    if (entity) {
      toggleDevice(entity);
    }
  }

  const handleAnchor = useCallback((next: SceneAnchor | null) => {
    setAnchor((current) => {
      if (!next) {
        return current === null ? current : null;
      }
      if (current
        && Math.abs(current.x - next.x) < 0.5
        && Math.abs(current.y - next.y) < 0.5
        && Math.abs(current.radius - next.radius) < 0.5) {
        return current;
      }
      return next;
    });
  }, []);

  function chooseEngine(next: RenderPreference): void {
    writeRenderPreference(next);
    setPreference(next);
    setEngineFailed(false);
  }

  function onEngineError(): void {
    setEngineFailed(true);
    onMessage("WebGL 初始化失败，已回退 SVG 3D 视图");
  }

  function action(entity: Entity, actionName: string, params: Record<string, unknown> = {}): void {
    void send(entity, { action: actionName, params });
  }

  return (
    <div className="plan-3d-shell" ref={containerRef}>
      <div className="plan-3d-engine" role="group" aria-label="3D 渲染引擎">
        <span className="muted small">
          {engine === "webgl" ? "WebGL 实时预览" : "SVG 轴测视图"}
          {engineFailed ? " · WebGL 不可用已回退" : ""}
        </span>
        <div className="panel-chips">
          <button
            className={preference === "auto" ? "chip active" : "chip"}
            aria-pressed={preference === "auto"}
            onClick={() => chooseEngine("auto")}
          >
            自动
          </button>
          <button
            className={preference === "webgl" ? "chip active" : "chip"}
            aria-pressed={preference === "webgl"}
            disabled={!capability?.webgl || engineFailed}
            title={capability?.webgl ? "使用 three.js 实时渲染" : "当前浏览器不支持 WebGL"}
            onClick={() => chooseEngine("webgl")}
          >
            WebGL
          </button>
          <button
            className={preference === "svg" ? "chip active" : "chip"}
            aria-pressed={preference === "svg"}
            onClick={() => chooseEngine("svg")}
          >
            SVG
          </button>
        </div>
      </div>

      <div className="plan-3d-engine" role="group" aria-label="3D 剖切视图">
        <span className="muted small">
          {cutawayEnabled
            ? "剖切视图已开启：近侧外墙削矮，便于看室内（可选视图）"
            : "剖切视图关闭：墙体按真实高厚度完整渲染（可选视图）"}
        </span>
        <div className="panel-chips">
          <button
            className={cutawayEnabled ? "chip active" : "chip"}
            aria-pressed={cutawayEnabled}
            title="可选视图：开启后只把挡在相机前的近侧外墙削矮，关闭时保持真实墙高"
            onClick={() => setCutawayEnabled((value) => !value)}
          >
            剖切视图
          </button>
        </div>
      </div>

      {scene.warnings.length > 0 && (
        <div className="plan-3d-warnings" role="status">
          {scene.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}

      {engine === "webgl" ? (
        <Plan3DWebGL
          model={model}
          entities={displayEntities}
          selectedId={selectedId}
          panelId={panelId}
          onSelect={setSelectedId}
          onTap={onTap}
          onOpenPanel={openPanel}
          onAnchor={handleAnchor}
          onError={onEngineError}
        />
      ) : (
        <Plan3DSvg
          scene={scene}
          byId={byId}
          selectedId={selectedId}
          panelId={panelId}
          containerRef={containerRef}
          onSelect={setSelectedId}
          onTap={onTap}
          onOpenPanel={openPanel}
          onAnchor={handleAnchor}
        />
      )}

      {engine === "svg" && scene.denseLabels > 0 && (
        <p className="plan-3d-dense-note">
          设备较密集，{scene.denseLabels} 个标签改为悬停或选中时显示；触屏长按设备即可查看名称与面板。
        </p>
      )}

      {panelEntity && (
        <DevicePanel
          entity={panelEntity}
          isAdmin={isAdmin}
          pending={Boolean(pending[panelEntity.id])}
          compact={compact}
          overlay={overlay}
          panelRef={panelRef}
          onClose={closePanel}
          onAction={(actionName, params) => action(panelEntity, actionName, params)}
          onRemove={onRemoveDevice ? () => onRemoveDevice(panelEntity.id) : undefined}
        />
      )}
    </div>
  );
}
