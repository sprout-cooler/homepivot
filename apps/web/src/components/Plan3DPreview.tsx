import { useEffect, useMemo, useRef, useState } from "react";
import { buildSceneModel, type SceneLayoutInput, type SceneTheme } from "../scene-model";
import type { WebGLSceneHandle } from "../webgl-scene";
import { detectLowEndDevice, detectWebGLSupport } from "../webgl-support";

/**
 * 2D 编辑页右侧的 3D 实时缩略预览。
 *
 * 复用 WebGL 娃娃屋场景，但以 preview 模式创建：关闭泛光/阴影/指针交互，
 * 只保留基础渲染。模型更新做 180ms 去抖，避免拖动时每帧重建场景；
 * 低端设备、没有 WebGL 或初始化失败时展示静态占位，不影响 2D 编辑。
 */

interface Plan3DPreviewProps {
  layout: SceneLayoutInput;
}

function readTheme(): SceneTheme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function useSceneTheme(): SceneTheme {
  const [theme, setTheme] = useState<SceneTheme>(readTheme);
  useEffect(() => {
    const root = document.documentElement;
    const update = (): void => setTheme(readTheme());
    update();
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const NOOP_CALLBACKS = {
  onTap: () => undefined,
  onDoubleTap: () => undefined,
  onLongPress: () => undefined,
  onBackgroundTap: () => undefined,
  onSelect: () => undefined,
  onAnchor: () => undefined
};

export function Plan3DPreview({ layout }: Plan3DPreviewProps) {
  const theme = useSceneTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<WebGLSceneHandle | null>(null);
  const layoutRef = useRef(layout);
  const themeRef = useRef(theme);
  layoutRef.current = layout;
  themeRef.current = theme;

  const [supported, setSupported] = useState<boolean | null>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [debouncedLayout, setDebouncedLayout] = useState(layout);

  useEffect(() => {
    setSupported(detectWebGLSupport() && !detectLowEndDevice());
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver !== "function") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries.some((entry) => entry.isIntersecting));
    }, { threshold: 0.05 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedLayout(layout), 180);
    return () => window.clearTimeout(timer);
  }, [layout]);

  useEffect(() => {
    if (!supported || !visible || handleRef.current) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    let cancelled = false;
    void import("../webgl-scene")
      .then(({ createWebGLScene }) => {
        if (cancelled || !canvasRef.current) {
          return;
        }
        handleRef.current = createWebGLScene({
          canvas: canvasRef.current,
          model: buildSceneModel(layoutRef.current, { theme: themeRef.current }),
          entities: [],
          preview: true,
          callbacks: NOOP_CALLBACKS
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
      setReady(false);
    };
  }, [supported, visible]);

  const model = useMemo(() => buildSceneModel(debouncedLayout, { theme }), [debouncedLayout, theme]);

  useEffect(() => {
    handleRef.current?.setModel(model);
  }, [model]);

  const placeholder = failed
    ? "3D 预览初始化失败，2D 编辑不受影响"
    : supported === false
      ? "低端设备或浏览器不支持 WebGL，已回退静态占位"
      : !visible
        ? "滚动到可视区域后加载 3D 预览"
        : !ready
          ? "正在准备 3D 场景…"
          : null;

  return (
    <section className="plan-preview" aria-label="3D 实时预览">
      <header className="plan-preview-head">
        <span className="panel-group-label">3D 实时预览</span>
        <span className="muted small">
          {layout.rooms.length} 间房 · {(layout.furniture ?? []).length} 件家具
        </span>
      </header>
      <div className="plan-preview-stage" ref={containerRef}>
        <canvas ref={canvasRef} className="plan-preview-canvas" aria-hidden={placeholder !== null} />
        {placeholder !== null && (
          <div className="plan-preview-placeholder" role="status">
            <span className="plan-preview-glyph" aria-hidden="true" />
            <p>{placeholder}</p>
          </div>
        )}
      </div>
      <p className="plan-preview-note">随 2D 编辑自动刷新，拖动结束后约 0.2 秒同步</p>
    </section>
  );
}
