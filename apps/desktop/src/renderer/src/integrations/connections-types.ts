/** Renderer-side shapes of the LAN and Remote Agent Control snapshots. */

import type {
  ControlCenterLanStatusSnapshot,
  ControlCenterRemoteControlSnapshot,
  ControlCenterRemotePairingResult,
} from "../../../ipc/control-center-ipc-contract.js";

export type LanStatusSnapshot = ControlCenterLanStatusSnapshot;
export type LanTopologyIssue = LanStatusSnapshot["topologyIssues"][number];
export type RemoteControlSnapshot = ControlCenterRemoteControlSnapshot;
export type RemoteControlConfigSnapshot = RemoteControlSnapshot["config"];
export type RemoteControlClientSummary = RemoteControlSnapshot["clients"][number];
export type RemoteControlScope = RemoteControlClientSummary["scopes"][number];
export type RemotePairingResult = ControlCenterRemotePairingResult;
