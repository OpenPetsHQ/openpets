import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ensurePrivateRuntimeDir, getSecureXdgRuntimeDir, getSocketRuntimeDir, tryChmod } from "../platform/runtime-paths.js";
import { writeAtomicJson } from "../shared/atomic-json-store.js";

import { app } from "electron";

import { openPetsIpcProtocol, openPetsIpcVersion } from "./local-ipc-protocol.js";

export interface OpenPetsDiscoveryFile {
  readonly protocolVersion: 1;
  readonly protocol: "openpets-ipc";
  readonly endpoint: string;
  readonly token: string;
  readonly appVersion: string;
  readonly pid: number;
  readonly platform: NodeJS.Platform;
}

export type IpcEndpoint =
  | { readonly kind: "tcp"; readonly host: string; readonly port: number }
  | { readonly kind: "path"; readonly path: string };

export function getDiscoveryFilePath(): string {
  if (process.env.OPENPETS_DISCOVERY_FILE) {
    return process.env.OPENPETS_DISCOVERY_FILE;
  }

  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "OpenPets", "runtime", "ipc.json");
  }

  if (process.platform === "win32") {
    return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "OpenPets", "runtime", "ipc.json");
  }

  const xdg = getSecureXdgRuntimeDir();
  if (xdg) {
    return join(xdg, "openpets", "ipc.json");
  }

  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "OpenPets", "runtime", "ipc.json");
}

export interface IpcEndpointConfig {
  readonly bindEndpoint: IpcEndpoint;
  readonly advertisedEndpoint: string;
}

export function createIpcEndpoint(): string {
  const config = getIpcEndpointConfig();
  return config.advertisedEndpoint;
}

export function getIpcEndpointConfig(): IpcEndpointConfig {
  const bindEnv = process.env.OPENPETS_IPC_BIND;
  const endpointEnv = process.env.OPENPETS_IPC_ENDPOINT;

  // Case 1: Both BIND and ENDPOINT set - BIND for listening, ENDPOINT for advertising
  if (bindEnv && endpointEnv) {
    const bindParsed = parseIpcEndpoint(bindEnv, { allowPortZero: true, allowNonLoopback: true });
    if (bindParsed.kind !== "tcp") {
      throw new Error("OPENPETS_IPC_BIND only supports TCP endpoints (e.g., tcp://0.0.0.0:37645 or tcp://127.0.0.1:37645).");
    }
    validateBindHost(bindParsed.host);
    const advertisedParsed = parseIpcEndpoint(endpointEnv, { allowPortZero: false, allowNonLoopback: true, allowHostname: true });
    if (advertisedParsed.kind !== "tcp") {
      throw new Error("OPENPETS_IPC_ENDPOINT must be a TCP endpoint when used with OPENPETS_IPC_BIND.");
    }
    // Advertised endpoint must have a concrete host (not 0.0.0.0 or ::)
    if (advertisedParsed.host === "0.0.0.0" || advertisedParsed.host === "::") {
      throw new Error("OPENPETS_IPC_ENDPOINT must specify a concrete host (not 0.0.0.0 or ::) when used as the advertised endpoint.");
    }
    validateAdvertisedHost(advertisedParsed.host);
    if (bindParsed.port !== 0 && advertisedParsed.port !== bindParsed.port) {
      throw new Error("OPENPETS_IPC_ENDPOINT must use the same port as OPENPETS_IPC_BIND unless OPENPETS_IPC_BIND uses port 0.");
    }
    return { bindEndpoint: bindParsed, advertisedEndpoint: formatTcpEndpoint(advertisedParsed.host, advertisedParsed.port) };
  }

  // Case 2: Only BIND set - use for both binding and advertising (if concrete)
  if (bindEnv) {
    const bindParsed = parseIpcEndpoint(bindEnv, { allowPortZero: true, allowNonLoopback: true });
    if (bindParsed.kind !== "tcp") {
      throw new Error("OPENPETS_IPC_BIND only supports TCP endpoints (e.g., tcp://0.0.0.0:37645 or tcp://127.0.0.1:37645).");
    }
    validateBindHost(bindParsed.host);
    // If binding to 0.0.0.0, we need a separate advertised endpoint
    if (bindParsed.host === "0.0.0.0") {
      throw new Error("When OPENPETS_IPC_BIND is set to 0.0.0.0, you must also set OPENPETS_IPC_ENDPOINT to specify the advertised endpoint (e.g., the WSL host IP or host.docker.internal).");
    }
    validateAdvertisedHost(bindParsed.host);
    return { bindEndpoint: bindParsed, advertisedEndpoint: formatTcpEndpoint(bindParsed.host, bindParsed.port) };
  }

  // Case 3: Only ENDPOINT set - invalid. ENDPOINT only advertises; BIND opts into TCP listening.
  if (endpointEnv) {
    throw new Error("OPENPETS_IPC_ENDPOINT only controls the advertised discovery endpoint. Set OPENPETS_IPC_BIND to opt into TCP IPC listening.");
  }

  // Case 4: No env vars - use platform default
  if (process.platform === "win32") {
    const pipePath = `\\\\.\\pipe\\openpets-${randomEndpointPart()}-${process.pid}`;
    return { bindEndpoint: { kind: "path", path: pipePath }, advertisedEndpoint: pipePath };
  }

  const runtimeDir = getSocketRuntimeDir();
  mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  ensurePrivateRuntimeDir(runtimeDir);
  const socketPath = join(runtimeDir, `openpets-${process.pid}.sock`);
  return { bindEndpoint: { kind: "path", path: socketPath }, advertisedEndpoint: socketPath };
}

export function formatTcpEndpoint(host: string, port: number): string {
  return host.includes(":") ? `tcp://[${host}]:${port}` : `tcp://${host}:${port}`;
}

export function parseIpcEndpoint(
  endpoint: string,
  options: { readonly allowPortZero?: boolean; readonly allowNonLoopback?: boolean; readonly allowHostname?: boolean } = {},
): IpcEndpoint {
  if (endpoint.length < 1 || endpoint.length > 240) throw new Error("OpenPets IPC endpoint length is invalid.");
  if (endpoint.includes("\0")) throw new Error("OpenPets IPC endpoint contains NUL.");

  if (endpoint.startsWith("tcp://")) {
    const authorityMatch = /^tcp:\/\/(\[[0-9A-Fa-f:]+\]|[^:/?#]+):(\d+)\/?$/.exec(endpoint);
    if (!authorityMatch) {
      throw new Error("OpenPets TCP IPC endpoint must be tcp://<host>:<port> with no credentials, path, query, or fragment.");
    }

    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new Error("OpenPets TCP IPC endpoint is invalid.");
    }

    if (url.protocol !== "tcp:" || url.username || url.password || (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash) {
      throw new Error("OpenPets TCP IPC endpoint must be tcp://<host>:<port> with no credentials, path, query, or fragment.");
    }

    const rawHost = authorityMatch[1]!;
    const rawPort = authorityMatch[2]!;
    // Parse with `http:` (a WHATWG special scheme) so octal/hex/integer IPv4 and IPv6
    // spellings are canonicalized instead of being treated as opaque hostnames.
    let normalizedUrl: URL;
    try {
      normalizedUrl = new URL(`http://${rawHost}:${rawPort}`);
    } catch {
      throw new Error("OpenPets TCP IPC endpoint is invalid.");
    }

    let host: string;

    if (rawHost.startsWith("[") && rawHost.endsWith("]")) {
      const normalizedIpv6 = normalizedUrl.hostname.startsWith("[") && normalizedUrl.hostname.endsWith("]")
        ? normalizedUrl.hostname.slice(1, -1).toLowerCase()
        : rawHost.slice(1, -1).toLowerCase();
      if (!isIPv6(normalizedIpv6) || normalizedIpv6.includes(".")) {
        throw new Error("OpenPets TCP IPC endpoint IPv6 host is invalid.");
      }
      if (!options.allowNonLoopback && !isIpv6Loopback(normalizedIpv6)) {
        throw new Error("OpenPets TCP IPC endpoint must bind to a loopback host (127.0.0.1 or ::1).");
      }
      host = normalizedIpv6;
    } else {
      // Reject non-canonical numeric spellings (e.g. octal/hex/integer IPv4) that URL normalizes.
      if (normalizedUrl.hostname !== rawHost.toLowerCase()) {
        throw new Error("OpenPets TCP IPC endpoint host is invalid.");
      }
      if (isCanonicalIpv4(rawHost)) {
        if (!options.allowNonLoopback && rawHost !== "127.0.0.1") {
          throw new Error("OpenPets TCP IPC endpoint must bind to a loopback host (127.0.0.1 or ::1).");
        }
        host = rawHost;
      } else if (options.allowHostname && isValidHostname(rawHost)) {
        const lowerHost = rawHost.toLowerCase();
        if (!options.allowNonLoopback && lowerHost !== "localhost") {
          throw new Error("OpenPets TCP IPC endpoint must bind to a loopback host (127.0.0.1 or ::1).");
        }
        host = lowerHost;
      } else {
        throw new Error("OpenPets TCP IPC endpoint host must be a valid IPv4/IPv6 address (or hostname for explicit OPENPETS_IPC_ENDPOINT).");
      }
    }

    const port = Number(rawPort);
    const minPort = options.allowPortZero ? 0 : 1;
    if (!Number.isInteger(port) || port < minPort || port > 65_535 || String(port) !== rawPort) {
      throw new Error("OpenPets TCP IPC endpoint port is invalid.");
    }

    return { kind: "tcp", host, port };
  }

  return { kind: "path", path: endpoint };
}

export function isAllowedLocalIpcPeerAddress(address: string | undefined, bindHost: string): boolean {
  if (!address) return false;
  if (isLoopbackAddress(address)) return true;
  if (isLoopbackAddress(bindHost)) return false;
  return isPrivateOrLocalAddress(address);
}

function isCanonicalIpv4(host: string): boolean {
  if (!isIPv4(host)) return false;
  return host.split(".").every((part) => String(Number(part)) === part);
}

function isValidHostname(host: string): boolean {
  if (host.length < 1 || host.length > 253) return false;
  const labels = host.split(".");
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) {
    return false;
  }
  const lastLabel = labels[labels.length - 1]!;
  return /[a-z]/i.test(lastLabel);
}

function parseIpv6Groups(address: string): number[] | null {
  if (!isIPv6(address)) return null;
  const lower = address.toLowerCase();
  if (lower.includes(".")) return null;
  const halves = lower.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 ? left.length !== 8 : missing < 1) return null;
  const parts = halves.length === 1 ? left : [...left, ...Array<string>(missing).fill("0"), ...right];
  const groups = parts.map((part) => Number.parseInt(part, 16));
  if (groups.some((group) => !Number.isInteger(group) || group < 0 || group > 0xffff)) return null;
  return groups;
}

function isIpv6Loopback(address: string): boolean {
  const groups = parseIpv6Groups(address);
  if (!groups) return false;
  return groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0
    && groups[4] === 0 && groups[5] === 0 && groups[6] === 0 && groups[7] === 1;
}

function isIpv6Ula(address: string): boolean {
  const groups = parseIpv6Groups(address);
  if (!groups) return false;
  return (groups[0]! & 0xfe00) === 0xfc00;
}

function validateAdvertisedHost(host: string): void {
  if (host === "0.0.0.0" || host === "::") {
    throw new Error("Advertised endpoint cannot use 0.0.0.0 or ::; specify a concrete address or hostname.");
  }

  if (isCanonicalIpv4(host)) {
    if (!isPrivateOrLocalIpv4(host)) {
      throw new Error(`Advertised endpoint host ${host} is not a private/local IPv4 address. Only loopback (127.0.0.1), private (10.x.x.x, 172.16-31.x.x, 192.168.x.x), link-local (169.254.x.x), or Tailscale/CGNAT (100.64-127.x.x) addresses are allowed.`);
    }
    return;
  }

  if (isIPv6(host)) {
    if (!isIpv6Loopback(host) && !isIpv6Ula(host)) {
      throw new Error(`Advertised endpoint IPv6 host ${host} is not loopback (::1) or ULA (fc00::/7).`);
    }
    return;
  }

  if (!isValidHostname(host)) {
    throw new Error(`Advertised endpoint host ${host} is not a valid address or hostname.`);
  }
}

function validateBindHost(host: string): void {
  if (host === "0.0.0.0") return;
  if (isPrivateOrLocalIpv4(host) || isIpv6Loopback(host) || isIpv6Ula(host)) return;
  throw new Error(`OPENPETS_IPC_BIND host ${host} is not an allowed local/private IP address. Only 0.0.0.0, private/local/CGNAT IPv4, IPv6 loopback (::1), or IPv6 ULA (fc00::/7) are allowed.`);
}

function isPrivateOrLocalIpv4(host: string): boolean {
  if (!isCanonicalIpv4(host)) return false;
  const parts = host.split(".").map(Number);

  // Loopback: 127.0.0.0/8
  if (parts[0] === 127) return true;

  // Private: 10.0.0.0/8
  if (parts[0] === 10) return true;

  // Private: 172.16.0.0/12
  if (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) return true;

  // Private: 192.168.0.0/16
  if (parts[0] === 192 && parts[1] === 168) return true;

  // Link-local: 169.254.0.0/16
  if (parts[0] === 169 && parts[1] === 254) return true;

  // Carrier-grade NAT / Tailscale: 100.64.0.0/10
  if (parts[0] === 100 && parts[1]! >= 64 && parts[1]! <= 127) return true;

  return false;
}

function isLoopbackAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice(7);
    return isCanonicalIpv4(mapped) && mapped.startsWith("127.");
  }
  if (isCanonicalIpv4(lower)) {
    return lower.startsWith("127.");
  }
  return isIpv6Loopback(lower);
}

function isPrivateOrLocalAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    return isPrivateOrLocalIpv4(lower.slice(7));
  }
  if (isCanonicalIpv4(lower)) {
    return isPrivateOrLocalIpv4(lower);
  }
  return isIpv6Loopback(lower) || isIpv6Ula(lower);
}

export function writeDiscoveryFile(endpoint: string, token: string): OpenPetsDiscoveryFile {
  const discovery: OpenPetsDiscoveryFile = {
    protocolVersion: openPetsIpcVersion,
    protocol: openPetsIpcProtocol,
    endpoint,
    token,
    appVersion: app.getVersion(),
    pid: process.pid,
    platform: process.platform,
  };

  const path = getDiscoveryFilePath();
  writeAtomicJson(path, discovery, { mode: 0o600, dirMode: 0o700 });
  tryChmod(dirname(path), 0o700);
  tryChmod(path, 0o600);
  return discovery;
}

export function removeDiscoveryFile(discovery: OpenPetsDiscoveryFile | null): void {
  if (!discovery) return;
  const path = getDiscoveryFilePath();
  try {
    const current = JSON.parse(readFileSync(path, "utf8")) as Partial<OpenPetsDiscoveryFile>;
    if (current.pid !== discovery.pid || current.token !== discovery.token || current.endpoint !== discovery.endpoint) {
      return;
    }
    rmSync(path, { force: true });
  } catch {
    // best-effort cleanup only
    return;
  }
}

export function cleanupUnixSocket(endpoint: string): void {
  if (endpoint.startsWith("tcp://")) return;
  if (process.platform === "win32") return;
  try {
    rmSync(endpoint, { force: true });
  } catch {
    // bind will report a real failure if cleanup was required but impossible
    return;
  }
}

export function protectUnixSocket(endpoint: string): void {
  if (endpoint.startsWith("tcp://")) return;
  if (process.platform === "win32") return;
  tryChmod(endpoint, 0o600);
}

function randomEndpointPart(): string {
  return randomBytes(8).toString("hex");
}
