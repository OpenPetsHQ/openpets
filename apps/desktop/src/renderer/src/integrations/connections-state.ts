export const DEFAULT_REMOTE_BIND_ADDRESS = "127.0.0.1";
export const DEFAULT_REMOTE_PORT = 18420;

/** Loopback IPv4 (127.0.0.0/8) stays on this machine and never crosses the LAN. */
export function isLoopbackRemoteBindAddress(address: string): boolean {
  const parts = address.trim().split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^(?:0|[1-9]\d*)$/.test(part) ? Number(part) : NaN));
  return octets[0] === 127 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255);
}

/**
 * True when enabling or saving Remote Control binds to a non-loopback address,
 * exposing the unencrypted TCP listener on the LAN.
 */
export function needsRemoteNetworkWarning(
  action: "enable" | "save",
  addressDraft: string,
): boolean {
  const trimmed = addressDraft.trim();
  const resolved = trimmed || (action === "enable" ? DEFAULT_REMOTE_BIND_ADDRESS : "");
  if (!resolved) return false;
  return !isLoopbackRemoteBindAddress(resolved);
}
