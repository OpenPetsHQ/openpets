/** Renderer-side shapes of the LAN and Remote Agent Control snapshots. */

export type LanTopologyIssue = {
  code: "self_reference" | "missing_reverse";
  host: string;
  edge: "left" | "right" | "up" | "down";
  neighbor: string;
};

export type LanStatusSnapshot = {
  mode: "off" | "server" | "client";
  localHost: string;
  serverUrl: string;
  port: number;
  auth: "token" | "none";
  authSource: "env" | "stored" | "generated" | "none";
  authInsecure: boolean;
  tokenHint: string | null;
  topologyHosts: number;
  topologyLinks: number;
  topologyIssues: LanTopologyIssue[];
  currentHost: string | null;
  clients: Array<{ host: string; lastSeen: number; position?: { x: number; y: number } }>;
  updatedAt: number;
  persistedCurrentHost: string | null;
  persistedUpdatedAt: number | null;
};

export type RemoteControlScope = "status" | "react" | "say";
export type RemoteControlConfigSnapshot = { enabled: boolean; address?: string; port?: number; listening: boolean };
export type RemoteControlClientSummary = {
  id: string;
  name: string;
  scopes: RemoteControlScope[];
  createdAt: number;
  updatedAt: number;
  lastActivityAt?: number;
  revoked: boolean;
  revokedAt?: number;
};
export type RemoteControlSnapshot = { config: RemoteControlConfigSnapshot; clients: RemoteControlClientSummary[] };
export type RemotePairingResult = { clientId: string; token: string };
