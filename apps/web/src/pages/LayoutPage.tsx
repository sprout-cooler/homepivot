import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Icon, PageHeader } from "../components/ui";

interface Entity { id: string; name: string }
interface Room { id: string; name: string; x: number; y: number; width: number; height: number }
interface DevicePoint { entityId: string; x: number; y: number }
interface Layout {
  id: string;
  name: string;
  image: string | null;
  width: number;
  height: number;
  scale: number | null;
  rooms: Room[];
  devices: DevicePoint[];
  updatedAt: string;
}

export function LayoutPage({ isAdmin }: { isAdmin: boolean }) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const dragRef = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([api<Layout>("/layout"), api<Entity[]>("/entities")]);
      setLayout(l);
      setEntities(e);
      setSelected(e[0]?.id ?? "");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "读取失败");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function pointFromEvent(event: React.PointerEvent<SVGSVGElement>): { x: number; y: number } {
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

  function onPointerDown(event: React.PointerEvent<SVGGElement>, entityId: string) {
    dragRef.current = entityId;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!dragRef.current || !layout) {
      return;
    }
    const point = pointFromEvent(event);
    const id = dragRef.current;
    setLayout({
      ...layout,
      devices: layout.devices.map((device) => device.entityId === id ? { ...device, ...point } : device)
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
      setLayout(saved);
      setMessage("布局已保存");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "保存失败");
    }
  }

  if (!layout) {
    return <div className="center">正在加载布局…</div>;
  }

  return (
    <div className="stack">
      <PageHeader
        eyebrow="空间编排"
        title="2D 户型"
        subtitle="拖动设备点安排位置，保存后同步到全屋视图。"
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
          </>
        ) : (
          <span className="muted small">编辑户型需要管理员权限</span>
        )}
        {message && <span className="toolbar-note">{message}</span>}
      </div>

      <div className="plan-shell">
        <div className="plan-legend">
          <span><i className="legend-dot room" aria-hidden="true" />房间区域</span>
          <span><i className="legend-dot device" aria-hidden="true" />设备节点</span>
          <span className="muted">拖动设备节点调整位置</span>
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
          {layout.rooms.map((room, index) => (
            <g key={room.id}>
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
              onPointerDown={(event) => onPointerDown(event, device.entityId)}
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
