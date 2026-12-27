import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { isIPv4, isIPv6 } from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import { isRecord, openPetsIpcProtocol, openPetsIpcVersion, OpenPetsClientError } from "./protocol.js";

export interface OpenPetsDiscoveryFile {
  readonly protocolVersion: 1;
  readonly protocol: "openpets-ipc";
  readonly endpoint: string;
  readonly token: string;
  readonly appVersion: string;
  readonly pid: number;
  readonly platform: NodeJS.Platform;
}

export type ParsedIpcEndpoint =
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

export function readDiscoveryFile(path = getDiscoveryFilePath()): OpenPetsDiscoveryFile {
  let raw: string;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) throw new OpenPetsClientError("invalid_discovery", "OpenPets discovery path is not a file.");
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof OpenPetsClientError) throw error;
    throw new OpenPetsClientError("unavailable", `OpenPets discovery file is unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
  }

  try {
    return validateDiscovery(JSON.parse(raw) as unknown);
  } catch (error) {
    if (error instanceof OpenPetsClientError) throw error;
    throw new OpenPetsClientError("invalid_discovery", "OpenPets discovery file is malformed JSON.");
  }
}

export function validateDiscovery(value: unknown): OpenPetsDiscoveryFile {
  if (!isRecord(value)) throw new OpenPetsClientError("invalid_discovery", "Discovery must be an object.");
  if (value.protocol !== openPetsIpcProtocol) throw new OpenPetsClientError("invalid_discovery", "Discovery protocol is invalid.");
  if (value.protocolVersion !== openPetsIpcVersion) throw new OpenPetsClientError("invalid_discovery", "Discovery protocol version is invalid.");
  if (typeof value.endpoint !== "string") throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint is invalid.");
  if (typeof value.token !== "string" || value.token.length < 16 || value.token.length > 256) throw new OpenPetsClientError("invalid_discovery", "Discovery token is invalid.");
  if (typeof value.appVersion !== "string") throw new OpenPetsClientError("invalid_discovery", "Discovery app version is invalid.");
  if (typeof value.pid !== "number" || !Number.isInteger(value.pid) || value.pid <= 0) throw new OpenPetsClientError("invalid_discovery", "Discovery pid is invalid.");
  if (value.platform !== "darwin" && value.platform !== "linux" && value.platform !== "win32") throw new OpenPetsClientError("invalid_discovery", "Discovery platform is invalid.");

  const endpoint = parseIpcEndpoint(value.endpoint);
  if (value.platform !== process.platform && !allowsCrossPlatformDiscovery(value.platform, endpoint)) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery platform does not match this client.");
  }

  return {
    protocolVersion: openPetsIpcVersion,
    protocol: openPetsIpcProtocol,
    endpoint: value.endpoint,
    token: value.token,
    appVersion: value.appVersion,
    pid: value.pid,
    platform: value.platform as NodeJS.Platform,
  };
}

export function validateEndpoint(endpoint: string): void {
  parseIpcEndpoint(endpoint);
}

export function parseIpcEndpoint(endpoint: string): ParsedIpcEndpoint {
  if (endpoint.length < 1 || endpoint.length > 240) throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint length is invalid.");
  if (endpoint.includes("\0")) throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint contains NUL.");

  if (endpoint.startsWith("tcp://")) {
    return parseTcpEndpoint(endpoint);
  }

  if (process.platform === "win32") {
    if (!endpoint.startsWith("\\\\.\\pipe\\openpets-") || endpoint.includes("/")) {
      throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint is not an OpenPets named pipe.");
    }
    return { kind: "path", path: endpoint };
  }

  if (!endpoint.startsWith("/") || endpoint.includes("://") || endpoint.includes("..")) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint is not an absolute Unix socket path.");
  }

  if (!basename(endpoint).startsWith("openpets-") || !basename(endpoint).endsWith(".sock")) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint filename is not an OpenPets socket.");
  }

  const parent = dirname(endpoint);
  const parentName = basename(parent);
  const isTmpRuntime = parent.startsWith("/tmp/") && parentName.startsWith("openpets-");
  const isXdgRuntime = parentName === "openpets";
  if (!isTmpRuntime && !isXdgRuntime) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery endpoint is outside an expected OpenPets runtime directory.");
  }

  return { kind: "path", path: endpoint };
}

function parseTcpEndpoint(endpoint: string): ParsedIpcEndpoint {
  const authorityMatch = /^tcp:\/\/(\[[0-9A-Fa-f:]+\]|[^:/?#]+):(\d+)\/?$/.exec(endpoint);
  if (!authorityMatch) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint must be tcp://<host>:<port> with no credentials, path, query, or fragment.");
  }

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint is invalid.");
  }

  if (url.protocol !== "tcp:" || url.username || url.password || (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint must be tcp://<host>:<port> with no credentials, path, query, or fragment.");
  }

  const rawHost = authorityMatch[1]!;
  const rawPort = authorityMatch[2]!;
  // Parse with `http:` (a WHATWG special scheme) so octal/hex/integer IPv4 and IPv6
  // spellings are canonicalized instead of being treated as opaque hostnames.
  let normalizedUrl: URL;
  try {
    normalizedUrl = new URL(`http://${rawHost}:${rawPort}`);
  } catch {
    throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint is invalid.");
  }

  let host: string;

  if (rawHost.startsWith("[") && rawHost.endsWith("]")) {
    const normalizedIpv6 = normalizedUrl.hostname.startsWith("[") && normalizedUrl.hostname.endsWith("]")
      ? normalizedUrl.hostname.slice(1, -1).toLowerCase()
      : rawHost.slice(1, -1).toLowerCase();
    if (!isIPv6(normalizedIpv6) || normalizedIpv6.includes(".")) {
      throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint IPv6 host is invalid.");
    }
    if (!isIpv6Loopback(normalizedIpv6) && !isIpv6Ula(normalizedIpv6)) {
      throw new OpenPetsClientError("invalid_discovery", `Discovery TCP endpoint IPv6 host ${normalizedIpv6} is not loopback (::1) or ULA (fc00::/7).`);
    }
    host = normalizedIpv6;
  } else {
    if (normalizedUrl.hostname !== rawHost.toLowerCase()) {
      throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint host is invalid.");
    }

    if (rawHost === "0.0.0.0") {
      throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint cannot use 0.0.0.0 as target host.");
    }

    if (isCanonicalIpv4(rawHost)) {
      if (!isPrivateOrLocalIpv4(rawHost)) {
        throw new OpenPetsClientError("invalid_discovery", `Discovery TCP endpoint host ${rawHost} is not a private/local IPv4 address. Only loopback (127.0.0.1), private (10.x.x.x, 172.16-31.x.x, 192.168.x.x), link-local (169.254.x.x), or Tailscale/CGNAT (100.64-127.x.x) addresses are allowed.`);
      }
      host = rawHost;
    } else if (isValidHostname(rawHost)) {
      host = rawHost.toLowerCase();
    } else {
      throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint host must be a valid private IPv4/IPv6 address or hostname.");
    }
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535 || String(port) !== rawPort) {
    throw new OpenPetsClientError("invalid_discovery", "Discovery TCP endpoint port is invalid.");
  }

  return { kind: "tcp", host, port };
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

function allowsCrossPlatformDiscovery(_platform: NodeJS.Platform, endpoint: ParsedIpcEndpoint): boolean {
  // Validated TCP endpoints support cross-platform clients (e.g. WSL, Docker, Tailscale).
  return endpoint.kind === "tcp";
}

function getSecureXdgRuntimeDir(): string | null {
  const dir = process.env.XDG_RUNTIME_DIR;
  if (!dir || !existsSync(dir)) return null;
  try {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) return null;
    if ((stat.mode & 0o777) !== 0o700) return null;
    return dir;
  } catch {
    return null;
  }
}
