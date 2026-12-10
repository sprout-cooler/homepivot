import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { apiUrl } from "../runtime";
import { Icon, PageHeader } from "../components/ui";
import { Plan3D } from "../components/Plan3D";
import {
  createLayoutCalibration,
  roomAreaSquareMeters,
  type LayoutCalibration
} from "../../../../packages/shared/src/index";

interface Entity { id: string; name: string }
interface Room { id: string; name: string; x: number; y: number; width: number; height: number }
interface DevicePoint { entityId: string; x: number; y: number }
interface Layout {
  id: string;
  name: string;
  image: string | null;
  imageOpacity: number;
  imageX: number;
  imageY: number;
  imageScale: number;
  width: number;
  height: number;
  scale: number | null;
  calibration: LayoutCalibration | null;
  rooms: Room[];
  devices: DevicePoint[];
  updatedAt: string;
}

type DragState =
  | { kind: "device"; entityId: string }
  | { kind: "image"; startX: number; startY: number; originX: number; originY: number };

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function withDefaults(layout: Layout): Layout {
  return {
    ...layout,
    image: layout.image ?? null,
    imageOpacity: Number.isFinite(layout.imageOpacity) ? layout.imageOpacity : 0.85,
    imageX: Number.isFinite(layout.imageX) ? layout.imageX : 0,
    imageY: Number.isFinite(layout.imageY) ? layout.imageY : 0,
    imageScale: Number.isFinite(layout.imageScale) ? layout.imageScale : 1,
    calibration: layout.calibration ?? null
  };
}

function metersPerPixel(layout: Layout): number | null {
  const value = layout.calibration?.metersPerPixel ?? layout.scale;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function LayoutPage({ isAdmin }: { isAdmin: boolean }) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationPoints, setCalibrationPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [calibrationLength, setCalibrationLength] = useState("5");
  const dragRef = useRef<DragState | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([api<Layout>("/layout"), api<Entity[]>("/entities")]);
      setLayout(withDefaults(l));
      setEntities(e);
      setSelected(e[0]?.id ?? "");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function pointFromEvent(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg || !layout) {
      return { x: 0, y: 0 };
    }
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * layout.width),
      y: Math.round(((event.clientY - rect.top) / rect.height) * layout.height)
    };
  }

  function onDevicePointerDown(event: React.PointerEvent<SVGGElement>, entityId: string) {
    if (calibrating) {
      return;
    }
    dragRef.current = { kind: "device", entityId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onImagePointerDown(event: React.PointerEvent<SVGImageElement>) {
    if (!layout || !isAdmin || calibrating) {
      return;
    }
    event.stopPropagation();
    const point = pointFromEvent(event);
    dragRef.current = {
      kind: "image",
      startX: point.x,
      startY: point.y,
      originX: layout.imageX,
      originY: layout.imageY
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || !layout) {
      return;
    }
    const point = pointFromEvent(event);
    if (drag.kind === "device") {
      setLayout({
        ...layout,
        devices: layout.devices.map((device) => device.entityId === drag.entityId ? { ...device, ...point } : device)
      });
      return;
    }
    setLayout({
      ...layout,
      imageX: Math.round(drag.originX + point.x - drag.startX),
      imageY: Math.round(drag.originY + point.y - drag.startY)
    });
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  function onPlanPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (!layout || !isAdmin || !calibrating) {
      return;
    }
    const point = pointFromEvent(event);
    if (calibrationPoints.length === 0) {
      setCalibrationPoints([point]);
      setMessage("已选择起点，请点击第二个点完成标定");
      return;
    }
    const lengthM = Number(calibrationLength);
    try {
      const calibration = createLayoutCalibration(calibrationPoints[0], point, lengthM);
      setLayout({ ...layout, calibration, scale: calibration.metersPerPixel });
      setCalibrationPoints([]);
      setCalibrating(false);
      setMessage(`比例标定完成：1 像素 ≈ ${calibration.metersPerPixel.toFixed(4)} 米，请保存布局`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "比例标定失败");
    }
  }

  function toggleCalibration() {
    if (!isAdmin) {
      return;
    }
    setCalibrationPoints([]);
    setCalibrating((current) => !current);
    setMessage(calibrating ? "已退出标定" : "请输入实际长度，然后依次点击两个已知点");
  }

  function clearCalibration() {
    if (!layout || !isAdmin) {
      return;
    }
    setCalibrationPoints([]);
    setCalibrating(false);
    setLayout({ ...layout, calibration: null, scale: null });
    setMessage("已清除比例标定");
  }

  function addRoom() {
    if (!layout || !isAdmin) {
      return;
    }
    setLayout({
      ...layout,
      rooms: [...layout.rooms, {
        id: `room-${Date.now()}`,
        name: `房间 ${layout.rooms.length + 1}`,
        x: 40 + layout.rooms.length * 30,
        y: 40 + layout.rooms.length * 20,
        width: 220,
        height: 150
      }]
    });
  }

  function addDevice() {
    if (!layout || !selected || !isAdmin) {
      return;
    }
    if (layout.devices.some((device) => device.entityId === selected)) {
      setMessage("该设备已加入布局");
      return;
    }
    setLayout({ ...layout, devices: [...layout.devices, { entityId: selected, x: 100, y: 100 }] });
  }

  async function save() {
    if (!layout) {
      return;
    }
    try {
      const saved = await api<Layout>("/layout", { method: "PUT", body: JSON.stringify(layout) });
      setLayout(withDefaults(saved));
      setMessage("布局已保存");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  async function onImageSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) {
      return;
    }
    if (!IMAGE_TYPES.includes(file.type)) {
      setMessage("底图仅支持 PNG / JPEG / WebP 图片");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage("底图不能超过 5MB");
      return;
    }
    setUploading(true);
    setMessage("");
    try {
      const dataUrl = await readAsDataUrl(file);
      const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
      const result = await api<{ image: string }>("/layout/image", {
        method: "POST",
        body: JSON.stringify({ type: file.type, data })
      });
      setLayout((prev) => prev ? {
        ...prev,
        image: result.image,
        imageX: 0,
        imageY: 0,
        imageScale: 1,
        calibration: null,
        scale: null
      } : prev);
      setMessage("底图已导入，可拖动对齐并调整缩放/透明度后保存布局");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "底图上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function removeImage() {
    if (!layout || !isAdmin) {
      return;
    }
    try {
      await api("/layout/image", { method: "DELETE" });
      setLayout({ ...layout, image: null });
      setMessage("底图已删除");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "删除底图失败");
    }
  }

  function fitImage() {
    setLayout((prev) => prev ? { ...prev, imageX: 0, imageY: 0, imageScale: 1 } : prev);
  }

  if (!layout) {
    return <div className="center">正在加载布局…</div>;
  }

  const imageUrl = layout.image ? `${apiUrl("/layout/image")}?v=${encodeURIComponent(layout.image)}` : null;
  const mpp = metersPerPixel(layout);

  return (
    <div className="stack">
      <PageHeader
        eyebrow="空间编排"
        title="2D / 3D 户型"
        subtitle="导入户型图作为底图，做两点比例标定后可查看房间面积；切换到 3D 查看墙体挤出与设备悬浮位置。"
        actions={
          isAdmin ? (
            <button className="btn" onClick={() => void save()}>
              <Icon name="save" size={15} />
              保存布局
            </button>
          ) : (
            <span className="chip chip-muted">只读权限</span>
          )
        }
      />

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="视图切换">
          <button
            type="button"
            className={viewMode === "2d" ? "active" : ""}
            aria-pressed={viewMode === "2d"}
            onClick={() => setViewMode("2d")}
          >
            2D
          </button>
          <button
            type="button"
            className={viewMode === "3d" ? "active" : ""}
            aria-pressed={viewMode === "3d"}
            onClick={() => setViewMode("3d")}
          >
            3D
          </button>
        </div>
        <span className="toolbar-sep" aria-hidden="true" />
        {isAdmin ? (
          <>
            <button className="btn ghost small" onClick={addRoom}>
              <Icon name="layout" size={15} />
              添加房间
            </button>
            <span className="toolbar-sep" aria-hidden="true" />
            <label className="inline-field">
              <span>实际长度</span>
              <input
                className="calibration-input"
                type="number"
                min="0.1"
                step="0.1"
                value={calibrationLength}
                onChange={(event) => setCalibrationLength(event.target.value)}
              />
              <span>米</span>
            </label>
            <button
              className={calibrating ? "btn ghost small active" : "btn ghost small"}
              onClick={toggleCalibration}
            >
              两点标定
            </button>
            {layout.calibration && (
              <button className="btn ghost small danger" onClick={clearCalibration}>
                清除标定
              </button>
            )}
            <span className="toolbar-sep" aria-hidden="true" />
            <label className="inline-field">
              <span>设备</span>
              <select value={selected} onChange={(event) => setSelected(event.target.value)}>
                {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
              </select>
            </label>
            <button className="btn ghost small" onClick={addDevice}>
              <Icon name="entities" size={15} />
              添加设备点
            </button>
            <span className="toolbar-sep" aria-hidden="true" />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="visually-hidden"
              onChange={(event) => void onImageSelected(event)}
            />
            <button
              className="btn ghost small"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <Icon name="auto" size={15} />
              {uploading ? "导入中…" : layout.image ? "替换底图" : "导入底图"}
            </button>
            {layout.image && (
              <button className="btn ghost small danger" onClick={() => void removeImage()}>
                删除底图
              </button>
            )}
          </>
        ) : (
          <span className="muted small">编辑户型需要管理员权限</span>
        )}
        {message && <span className="toolbar-note">{message}</span>}
      </div>

      {layout.image && isAdmin && viewMode === "2d" && (
        <div className="toolbar plan-image-bar">
          <label className="inline-field">
            <span>缩放</span>
            <input
              type="range"
              min="0.1"
              max="3"
              step="0.05"
              value={layout.imageScale}
              onChange={(event) => setLayout({ ...layout, imageScale: Number(event.target.value) })}
            />
            <span className="range-value">{layout.imageScale.toFixed(2)}×</span>
          </label>
          <label className="inline-field">
            <span>透明度</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={layout.imageOpacity}
              onChange={(event) => setLayout({ ...layout, imageOpacity: Number(event.target.value) })}
            />
            <span className="range-value">{Math.round(layout.imageOpacity * 100)}%</span>
          </label>
          <button className="btn ghost small" onClick={fitImage}>适配画布</button>
          <span className="toolbar-note">在画布上拖动底图可对齐，调整后点「保存布局」持久化</span>
        </div>
      )}

      {viewMode === "2d" && mpp !== null && (
        <div className="toolbar plan-calibration-bar">
          <span>比例尺</span>
          <strong>{mpp.toFixed(4)} 米 / 像素</strong>
          {layout.calibration && (
            <span className="muted">
              标定长度 {layout.calibration.lengthM} 米
            </span>
          )}
          <span className="muted">房间面积按标定结果自动换算</span>
        </div>
      )}

      <div className="plan-shell">
        <div className="plan-legend">
          <span><i className="legend-dot room" aria-hidden="true" />房间区域</span>
          <span><i className="legend-dot device" aria-hidden="true" />设备节点</span>
          {viewMode === "2d" && layout.image && <span><i className="legend-dot image" aria-hidden="true" />导入底图</span>}
          {viewMode === "2d" && layout.calibration && <span><i className="legend-dot calibration" aria-hidden="true" />比例标定</span>}
          <span className="muted">
            {viewMode === "3d"
              ? "轴测视图：房间墙体挤出，设备节点悬浮在落点上方"
              : layout.image && isAdmin
                ? "拖动底图对齐，拖动设备节点调整位置"
                : "拖动设备节点调整位置"}
          </span>
        </div>
        {viewMode === "3d" ? (
          <Plan3D layout={layout} entities={entities} />
        ) : (
        <svg
          ref={svgRef}
          className={calibrating ? "plan-canvas calibrating" : "plan-canvas"}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          style={{ touchAction: "none" }}
          onPointerDown={onPlanPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          <defs>
            <pattern id="plan-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path className="plan-grid-line" d="M40 0H0v40" fill="none" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width={layout.width} height={layout.height} fill="url(#plan-grid)" />
          {imageUrl && (
            <image
              className={isAdmin ? "plan-image editable" : "plan-image"}
              href={imageUrl}
              x={layout.imageX}
              y={layout.imageY}
              width={layout.width * layout.imageScale}
              height={layout.height * layout.imageScale}
              preserveAspectRatio="xMidYMid meet"
              opacity={layout.imageOpacity}
              onPointerDown={onImagePointerDown}
            />
          )}
          {layout.rooms.map((room, index) => {
            const area = roomAreaSquareMeters(room, mpp);
            return (
              <g key={room.id} pointerEvents="none">
                <rect
                  className={index % 2 === 0 ? "room-shape room-mint" : "room-shape room-amber"}
                  x={room.x}
                  y={room.y}
                  width={room.width}
                  height={room.height}
                  rx={12}
                  strokeWidth={1.5}
                />
                <text x={room.x + 14} y={room.y + 28} className="room-label">{room.name}</text>
                {area !== null && (
                  <text x={room.x + 14} y={room.y + 49} className="room-area">
                    {area.toFixed(1)} m²
                  </text>
                )}
              </g>
            );
          })}
          {layout.devices.map((device) => (
            <g
              key={device.entityId}
              className="device-pin"
              onPointerDown={(event) => onDevicePointerDown(event, device.entityId)}
            >
              <circle className="device-halo" cx={device.x} cy={device.y} r="22" />
              <circle className="device-core" cx={device.x} cy={device.y} r="10" />
              <text className="device-label" x={device.x + 18} y={device.y + 5}>
                {entities.find((entity) => entity.id === device.entityId)?.name ?? device.entityId}
              </text>
            </g>
          ))}
          {layout.calibration && (
            <g pointerEvents="none">
              <line
                className="calibration-line"
                x1={layout.calibration.start.x}
                y1={layout.calibration.start.y}
                x2={layout.calibration.end.x}
                y2={layout.calibration.end.y}
              />
              <circle className="calibration-endpoint" cx={layout.calibration.start.x} cy={layout.calibration.start.y} r="8" />
              <circle className="calibration-endpoint" cx={layout.calibration.end.x} cy={layout.calibration.end.y} r="8" />
              <text
                className="calibration-label"
                x={(layout.calibration.start.x + layout.calibration.end.x) / 2 + 12}
                y={(layout.calibration.start.y + layout.calibration.end.y) / 2 - 12}
              >
                {layout.calibration.lengthM} m
              </text>
            </g>
          )}
          {calibrating && calibrationPoints.length > 0 && (
            <circle
              className="calibration-endpoint"
              cx={calibrationPoints[0].x}
              cy={calibrationPoints[0].y}
              r="8"
              pointerEvents="none"
            />
          )}
        </svg>
        )}
      </div>
    </div>
  );
}
