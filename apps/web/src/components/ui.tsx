import type { ReactNode } from "react";
import { useLive } from "../live-context";
import type { ThemeMode } from "../theme";
import type { LiveStatus } from "../ws";

export type IconName =
  | "pivot"
  | "dashboard"
  | "entities"
  | "layout"
  | "rules"
  | "audit"
  | "settings"
  | "logout"
  | "refresh"
  | "save"
  | "light"
  | "fan"
  | "cover"
  | "climate"
  | "sensor"
  | "plug"
  | "lock"
  | "device"
  | "clock"
  | "user"
  | "shield"
  | "bolt"
  | "scene"
  | "bell"
  | "sun"
  | "moon"
  | "auto";

const paths: Record<IconName, ReactNode> = {
  pivot: (
    <>
      <path d="m3 10.5 9-7.5 9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6.5h5V21" />
    </>
  ),
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </>
  ),
  entities: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <rect x="10" y="10" width="4" height="4" rx="1" />
      <path d="M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2" />
    </>
  ),
  layout: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 10h7V3M10 10v11M10 14h11" />
    </>
  ),
  rules: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />,
  audit: (
    <>
      <path d="M12 3 4 6v6c0 5 3.5 7.5 8 9 4.5-1.5 8-4 8-9V6l-8-3z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h10M18 18h2" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="16" cy="18" r="2" />
    </>
  ),
  logout: (
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="m15 8 4 4-4 4M19 12H9" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v5h7V3M8 21v-6h8v6" />
    </>
  ),
  light: (
    <>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4.9 1 .9 1.7V17h5.2v-1.4c0-.7.3-1.3.9-1.7A6 6 0 0 0 12 3z" />
    </>
  ),
  fan: (
    <>
      <path d="M3 8h10a3 3 0 1 0-3-3" />
      <path d="M3 12h14a3 3 0 1 1-3 3" />
      <path d="M3 16h8" />
    </>
  ),
  cover: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M4 8h16M4 12h16M4 16h16" />
    </>
  ),
  climate: (
    <>
      <path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z" />
      <path d="M12 9v6" />
    </>
  ),
  sensor: <path d="M3 12h4l2-7 4 14 2-7h6" />,
  plug: (
    <>
      <path d="M12 3v9" />
      <path d="M6.6 6.6a7 7 0 1 0 10.8 0" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  device: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="3" />
      <path d="M9 7h6M9 11h6M9 15h3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  shield: <path d="M12 3 4 6v6c0 5 3.5 7.5 8 9 4.5-1.5 8-4 8-9V6l-8-3z" />,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />,
  scene: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m10 9 5 3-5 3z" />
      <path d="M7 20v1M17 20v1" />
    </>
  ),
  bell: (
    <>
      <path d="M6 9a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6z" />
      <path d="M10 18a2 2 0 0 0 4 0" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" />,
  auto: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
      <path d="M8 10.5h2l1 3 2-6 1 3h2" />
    </>
  )
};

export function Icon({
  name,
  size = 18,
  className
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}

export type Tone = "ok" | "warn" | "danger" | "muted" | "accent";

export function StatusChip({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="header-actions">{actions}</div>}
    </header>
  );
}

const liveLabels: Record<LiveStatus, string> = {
  connecting: "连接中",
  open: "实时在线",
  reconnecting: "重连中",
  offline: "已离线",
  unauthorized: "未授权"
};

const liveHints: Record<LiveStatus, string> = {
  connecting: "正在建立实时通道",
  open: "实时通道已连接，状态变化会自动推送",
  reconnecting: "实时通道断开，正在按退避策略重连",
  offline: "实时通道已断开，页面改为定时刷新",
  unauthorized: "实时通道未授权，请重新登录"
};

export function LiveBadge() {
  const { status } = useLive();
  return (
    <span className={`live-badge live-${status}`} title={liveHints[status]}>
      <span className="live-dot" aria-hidden="true" />
      {liveLabels[status]}
    </span>
  );
}

const themeOptions: Array<{ mode: ThemeMode; label: string; icon: IconName }> = [
  { mode: "system", label: "跟随系统", icon: "auto" },
  { mode: "light", label: "亮色", icon: "sun" },
  { mode: "dark", label: "暗色", icon: "moon" }
];

export function ThemeSwitch({
  mode,
  onChange
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  return (
    <div className="theme-switch" role="group" aria-label="外观主题">
      {themeOptions.map((option) => (
        <button
          key={option.mode}
          type="button"
          className={mode === option.mode ? "theme-option active" : "theme-option"}
          aria-pressed={mode === option.mode}
          title={option.label}
          aria-label={option.label}
          onClick={() => onChange(option.mode)}
        >
          <Icon name={option.icon} size={14} />
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  icon = "device",
  title,
  hint
}: {
  icon?: IconName;
  title: string;
  hint?: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={20} />
      </span>
      <strong>{title}</strong>
      {hint && <p>{hint}</p>}
    </div>
  );
}

export function formatTime(value?: string | null): string {
  if (!value) {
    return "-";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

export function domainIcon(domain: string): IconName {
  switch (domain) {
    case "light":
      return "light";
    case "fan":
      return "fan";
    case "cover":
      return "cover";
    case "climate":
      return "climate";
    case "sensor":
      return "sensor";
    case "switch":
      return "plug";
    case "lock":
      return "lock";
    default:
      return "device";
  }
}
