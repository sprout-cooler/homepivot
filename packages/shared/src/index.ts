export type Role = "admin" | "member";

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  source: "session" | "gateway";
}

export interface UserAccount {
  id: string;
  username: string;
  role: Role;
  disabled: boolean;
  source: "local" | "gateway";
  createdAt: string;
}

export interface Entity {
  id: string;
  domain: string;
  name: string;
  area: string | null;
  state: string;
  attributes: Record<string, unknown>;
  updatedAt: string;
}

export type CommandStatus = "accepted" | "confirmed" | "rejected" | "failed" | "unconfirmed";

export interface CommandTicket {
  id: string;
  entityId: string;
  action: string;
  params: Record<string, unknown>;
  requestedBy: string;
  status: CommandStatus;
  detail: string;
  createdAt: string;
  updatedAt: string;
}

export interface LayoutDevice {
  entityId: string;
  x: number;
  y: number;
}

export interface LayoutRoom {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloorLayout {
  id: string;
  name: string;
  image: string | null;
  width: number;
  height: number;
  scale: number | null;
  rooms: LayoutRoom[];
  devices: LayoutDevice[];
  updatedAt: string;
}

export interface RuleCondition {
  entityId: string;
  operator: "eq" | "neq" | "gt" | "lt";
  value: string | number;
}

export interface RuleAction {
  entityId: string;
  service: string;
  params: Record<string, unknown>;
}

export interface RuleDefinition {
  id: string;
  name: string;
  condition: RuleCondition;
  action: RuleAction;
  mode: "suggest" | "auto";
  enabled: boolean;
  grantedBy: string | null;
  createdAt: string;
}

export interface RuleRun {
  id: string;
  ruleId: string;
  status: "suggested" | "executed" | "blocked" | "error";
  detail: string;
  createdAt: string;
}

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

export interface HaSettings {
  url: string;
  token: string;
  mode: "live" | "mock";
  allowedTargets: string[];
}

export interface PublicHaSettings {
  url: string;
  mode: "live" | "mock";
  allowedTargets: string[];
  configured: boolean;
}
