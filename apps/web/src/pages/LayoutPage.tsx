import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { apiUrl } from "../runtime";
import { Icon, PageHeader } from "../components/ui";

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
    imageScale: Number.isFinite(layout.imageScale) ? layout.imageScale : 1
  };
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
    dragRef.current = { kind: "device", entityId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onImagePointerDown(event: React.PointerEvent<SVGImageElement>) {
    if (!layout || !isAdmin) {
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
        imageScale: 1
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

  return (
    <div className="stack">
      <PageHeader
        eyebrow="空间编排"
        title="2D 户型"
        subtitle="导入户型图作为底图，拖动对齐并调整透明度，设备节点仍叠加在底图上。"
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
        {isAdmin ? (
          <>
            <button className="btn ghost small" onClick={addRoom}>
              <Icon name="layout" size={15} />
              添加房间
            </button>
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

      {layout.image && isAdmin && (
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

      <div className="plan-shell">
        <div className="plan-legend">
          <span><i className="legend-dot room" aria-hidden="true" />房间区域</span>
          <span><i className="legend-dot device" aria-hidden="true" />设备节点</span>
          {layout.image && <span><i className="legend-dot image" aria-hidden="true" />导入底图</span>}
          <span className="muted">{layout.image && isAdmin ? "拖动底图对齐，拖动设备节点调整位置" : "拖动设备节点调整位置"}</span>
        </div>
        <svg
          ref={svgRef}
          className="plan-canvas"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          style={{ touchAction: "none" }}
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
          {layout.rooms.map((room, index) => (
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
            </g>
          ))}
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
        </svg>
      </div>
    </div>
  );
}
