import assert from "node:assert/strict";
import { register } from "node:module";

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "5.0.0" };
  export default { app };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const {
  formatTcpEndpoint,
  getIpcEndpointConfig,
  isAllowedLocalIpcPeerAddress,
  parseIpcEndpoint,
} = await import("../../src/ipc/local-ipc-paths.js");

function withIpcEnv(vars: { readonly bind?: string; readonly endpoint?: string }, run: () => void): void {
  const prevBind = process.env.OPENPETS_IPC_BIND;
  const prevEndpoint = process.env.OPENPETS_IPC_ENDPOINT;
  if (vars.bind === undefined) delete process.env.OPENPETS_IPC_BIND;
  else process.env.OPENPETS_IPC_BIND = vars.bind;
  if (vars.endpoint === undefined) delete process.env.OPENPETS_IPC_ENDPOINT;
  else process.env.OPENPETS_IPC_ENDPOINT = vars.endpoint;
  try {
    run();
  } finally {
    if (prevBind === undefined) delete process.env.OPENPETS_IPC_BIND;
    else process.env.OPENPETS_IPC_BIND = prevBind;
    if (prevEndpoint === undefined) delete process.env.OPENPETS_IPC_ENDPOINT;
    else process.env.OPENPETS_IPC_ENDPOINT = prevEndpoint;
  }
}

// Tailscale CGNAT (100.64.0.0/10) bind & advertised endpoints
withIpcEnv({ bind: "tcp://100.64.0.1:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "100.64.0.1", port: 37645 });
  assert.equal(config.advertisedEndpoint, "tcp://100.64.0.1:37645");
});

withIpcEnv({ bind: "tcp://100.127.255.254:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "100.127.255.254", port: 37645 });
});

// IPv6 loopback (::1) and ULA (fc00::/7) bind & advertised endpoints
withIpcEnv({ bind: "tcp://[::1]:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "::1", port: 37645 });
  assert.equal(config.advertisedEndpoint, "tcp://[::1]:37645");
});

withIpcEnv({ bind: "tcp://[fd7a:115c:a1e0::1]:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "fd7a:115c:a1e0::1", port: 37645 });
  assert.equal(config.advertisedEndpoint, "tcp://[fd7a:115c:a1e0::1]:37645");
});

withIpcEnv({ bind: "tcp://[fc00::1]:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "fc00::1", port: 37645 });
  assert.equal(config.advertisedEndpoint, "tcp://[fc00::1]:37645");
});

// Explicit hostname in OPENPETS_IPC_ENDPOINT (e.g. Docker container -> host)
withIpcEnv({ bind: "tcp://0.0.0.0:37645", endpoint: "tcp://host.docker.internal:37645" }, () => {
  const config = getIpcEndpointConfig();
  assert.deepEqual(config.bindEndpoint, { kind: "tcp", host: "0.0.0.0", port: 37645 });
  assert.equal(config.advertisedEndpoint, "tcp://host.docker.internal:37645");
});

// Wildcard 0.0.0.0 without OPENPETS_IPC_ENDPOINT remains rejected
withIpcEnv({ bind: "tcp://0.0.0.0:37645" }, () => {
  assert.throws(() => getIpcEndpointConfig());
});

// Hostnames are rejected as bind addresses
withIpcEnv({ bind: "tcp://host.docker.internal:37645" }, () => {
  assert.throws(() => getIpcEndpointConfig());
});

// Public IPv4, out-of-range CGNAT, non-canonical IPv4, public/link-local/wildcard IPv6 remain rejected
for (const invalidBind of [
  "tcp://8.8.8.8:37645",
  "tcp://100.63.255.255:37645",
  "tcp://100.128.0.1:37645",
  "tcp://0177.0.0.1:37645",
  "tcp://0x08080808:37645",
  "tcp://[::]:37645",
  "tcp://[2001:4860:4860::8888]:37645",
  "tcp://[fe80::1]:37645",
  "tcp://[fc::1]:37645",
]) {
  withIpcEnv({ bind: invalidBind }, () => {
    assert.throws(() => getIpcEndpointConfig(), `expected invalid bind to fail: ${invalidBind}`);
  });
}

for (const invalidEndpoint of [
  "tcp://0.0.0.0:37645",
  "tcp://[::]:37645",
  "tcp://8.8.8.8:37645",
  "tcp://100.63.255.255:37645",
  "tcp://100.128.0.1:37645",
  "tcp://0x08080808:37645",
  "tcp://[2001:4860:4860::8888]:37645",
  "tcp://[fe80::1]:37645",
  "tcp://[fc::1]:37645",
]) {
  withIpcEnv({ bind: "tcp://0.0.0.0:37645", endpoint: invalidEndpoint }, () => {
    assert.throws(() => getIpcEndpointConfig(), `expected invalid advertised endpoint to fail: ${invalidEndpoint}`);
  });
}

// Endpoint formatting brackets IPv6 literals cleanly
assert.equal(formatTcpEndpoint("127.0.0.1", 37645), "tcp://127.0.0.1:37645");
assert.equal(formatTcpEndpoint("::1", 37645), "tcp://[::1]:37645");
assert.equal(formatTcpEndpoint("fd7a:115c:a1e0::1", 37645), "tcp://[fd7a:115c:a1e0::1]:37645");
assert.equal(formatTcpEndpoint("host.docker.internal", 37645), "tcp://host.docker.internal:37645");
assert.deepEqual(parseIpcEndpoint("tcp://[::1]:37645"), { kind: "tcp", host: "::1", port: 37645 });

// Peer address checks: loopback bind rejects non-loopback peers
assert.equal(isAllowedLocalIpcPeerAddress("127.0.0.1", "127.0.0.1"), true);
assert.equal(isAllowedLocalIpcPeerAddress("::1", "127.0.0.1"), true);
assert.equal(isAllowedLocalIpcPeerAddress("::1", "::1"), true);
assert.equal(isAllowedLocalIpcPeerAddress("100.64.0.1", "127.0.0.1"), false);
assert.equal(isAllowedLocalIpcPeerAddress("fd7a:115c:a1e0::1", "::1"), false);

// Non-loopback bind allows Tailscale CGNAT and IPv6 ULA peers, rejects public peers
assert.equal(isAllowedLocalIpcPeerAddress("100.64.0.5", "0.0.0.0"), true);
assert.equal(isAllowedLocalIpcPeerAddress("::ffff:100.64.0.5", "0.0.0.0"), true);
assert.equal(isAllowedLocalIpcPeerAddress("fd7a:115c:a1e0::2", "fd7a:115c:a1e0::1"), true);
assert.equal(isAllowedLocalIpcPeerAddress("fc00::2", "0.0.0.0"), true);
assert.equal(isAllowedLocalIpcPeerAddress("8.8.8.8", "0.0.0.0"), false);
assert.equal(isAllowedLocalIpcPeerAddress("::ffff:8.8.8.8", "0.0.0.0"), false);
assert.equal(isAllowedLocalIpcPeerAddress("100.128.0.1", "0.0.0.0"), false);
assert.equal(isAllowedLocalIpcPeerAddress("2001:4860:4860::8888", "0.0.0.0"), false);
assert.equal(isAllowedLocalIpcPeerAddress("fe80::1", "0.0.0.0"), false);
assert.equal(isAllowedLocalIpcPeerAddress("fc::1", "0.0.0.0"), false);

console.log("Local IPC paths and peer validation passed.");
