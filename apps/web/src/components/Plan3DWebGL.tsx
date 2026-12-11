import { useEffect, useRef } from "react";
import type { Entity } from "../../../../packages/shared/src/index";
import type { SceneModel } from "../scene-model";
import type { WebGLSceneHandle } from "../webgl-scene";
import type { SceneAnchor } from "./Plan3DSvg";

/**
 * WebGL 渲染宿主：three.js 运行时通过动态 import 加载，
 * 2D 视图与 SVG 回退都不会为 WebGL 付出首屏体积。
 */

interface Plan3DWebGLProps {
  model: SceneModel;
  entities: Entity[];
  selectedId: string | null;
  /** 面板打开的设备；锚点跟着它走，点击空白取消选中时面板不跳动。 */
  panelId: string | null;
  onSelect: (entityId: string | null) => void;
  onTap: (entityId: string) => void;
  onOpenPanel: (entityId: string) => void;
  onAnchor: (anchor: SceneAnchor | null) => void;
  onError: (error: unknown) => void;
}

export function Plan3DWebGL(props: Plan3DWebGLProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<WebGLSceneHandle | null>(null);
  const callbacksRef = useRef(props);
  callbacksRef.current = props;

  useEffect(() => {
    let cancelled = false;
    let handle: WebGLSceneHandle | null = null;
    void import("../webgl-scene")
      .then(({ createWebGLScene }) => {
        if (cancelled || !canvasRef.current) {
          return;
        }
        const current = callbacksRef.current;
        handle = createWebGLScene({
          canvas: canvasRef.current,
          model: current.model,
          entities: current.entities,
          callbacks: {
            onTap: (entityId) => callbacksRef.current.onTap(entityId),
            onDoubleTap: (entityId) => callbacksRef.current.onOpenPanel(entityId),
            onLongPress: (entityId) => callbacksRef.current.onOpenPanel(entityId),
            onBackgroundTap: () => undefined,
            onSelect: (entityId) => callbacksRef.current.onSelect(entityId),
            onAnchor: (anchor) => callbacksRef.current.onAnchor(anchor),
            onError: (error) => callbacksRef.current.onError(error)
          }
        });
        handleRef.current = handle;
        handle.setSelected(current.selectedId);
        handle.setAnchorTarget(current.panelId);
      })
      .catch((error) => {
        if (!cancelled) {
          callbacksRef.current.onError(error);
        }
      });
    return () => {
      cancelled = true;
      handle?.dispose();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.setModel(props.model);
  }, [props.model]);

  useEffect(() => {
    handleRef.current?.setEntities(props.entities);
  }, [props.entities]);

  useEffect(() => {
    handleRef.current?.setSelected(props.selectedId);
  }, [props.selectedId]);

  useEffect(() => {
    handleRef.current?.setAnchorTarget(props.panelId);
  }, [props.panelId]);

  return (
    <canvas
      ref={canvasRef}
      className="plan-3d-webgl"
      role="img"
      aria-label="3D 户型实时预览：拖动旋转，滚轮或双指缩放，单击设备开关，双击或长按打开调控面板"
    />
  );
}
