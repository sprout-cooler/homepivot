import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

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
    <div>
      <div className="row">
        <h1>2D 户型</h1>
        {isAdmin && <button className="secondary" onClick={addRoom}>添加房间</button>}
        {isAdmin && (
          <>
            <select value={selected} onChange={(event) => setSelected(event.target.value)}>
              {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
            </select>
            <button className="secondary" onClick={addDevice}>添加设备点</button>
            <button onClick={() => void save()}>保存</button>
          </>
        )}
      </div>
      {message && <p className="muted">{message}</p>}
      <div className="card">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          style={{ background: "#f8fafc", border: "1px solid #e4e7ec", borderRadius: 8, touchAction: "none" }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          {layout.rooms.map((room) => (
            <g key={room.id}>
              <rect x={room.x} y={room.y} width={room.width} height={room.height} fill="#e0e7ff" stroke="#4f46e5" />
              <text x={room.x + 10} y={room.y + 24} fontSize="18" fill="#312e81">{room.name}</text>
            </g>
          ))}
          {layout.devices.map((device) => (
            <g key={device.entityId} onPointerDown={(event) => onPointerDown(event, device.entityId)}>
              <circle cx={device.x} cy={device.y} r="12" fill="#dc2626" stroke="white" strokeWidth="2" />
              <text x={device.x + 16} y={device.y + 5} fontSize="14" fill="#111827">
                {entities.find((entity) => entity.id === device.entityId)?.name ?? device.entityId}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
