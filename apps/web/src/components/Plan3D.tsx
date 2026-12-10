import { useMemo } from "react";
import { buildPlan3D, type Plan3DLayoutInput } from "../plan-3d";

interface EntityName {
  id: string;
  name: string;
}

function formatArea(area: number | null): string {
  return area === null ? "未标定" : `${area.toFixed(1)} m²`;
}

export function Plan3D({ layout, entities }: { layout: Plan3DLayoutInput; entities: EntityName[] }) {
  const scene = useMemo(() => buildPlan3D(layout), [layout]);
  const names = useMemo(() => new Map(entities.map((entity) => [entity.id, entity.name])), [entities]);

  return (
    <svg
      className="plan-canvas plan-3d-canvas"
      viewBox={scene.viewBox}
      width="100%"
      role="img"
      aria-label="3D 户型视图"
    >
      <g className="plan-3d-rooms">
        {scene.rooms.map((room) => (
          <g key={room.id}>
            {room.walls.map((wall, index) => (
              <polygon key={`${room.id}-wall-${index}`} className={`room-3d-wall ${wall.className}`} points={wall.points} />
            ))}
            <polygon className="room-3d-floor" points={room.floor} />
            <polygon className="room-3d-outline" points={room.outline} />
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
        {scene.devices.map((device) => (
          <g key={device.entityId} className="device-3d">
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
            <text className="device-3d-label" x={device.label.x} y={device.label.y}>
              {names.get(device.entityId) ?? device.entityId}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
