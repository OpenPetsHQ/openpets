import assert from "node:assert/strict";

process.env.OPENPETS_LOG_CONSOLE = "1";
const {
  error,
  info,
  redactLogText,
  registerRedactedSecret,
  unregisterRedactedSecret,
} = await import("../../src/shared/logger.js");

const runtimeToken = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_ABCDE";
assert.equal(runtimeToken.length, 43, "the fixture must match randomBytes(32).toString('base64url') length");
const endpoint = "tcp://100.64.0.1:4567";
const unixPath = "/Users/alvin/Library/Application Support/OpenPets/domain-v5/openpets-state.json";
const urlPath = "https://cdn.openpets.dev/catalog/v3/pets/hoodie-cat-motion-archive-2026/spritesheet.webp";
const sha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// Non-secret long strings (Unix paths, URLs, SHA-256 digests) must survive redaction intact.
assert.equal(redactLogText(unixPath), unixPath, "Unix file paths must not be destroyed");
assert.equal(redactLogText(urlPath), urlPath, "URL paths must not be destroyed");
assert.equal(redactLogText(`sha256=${sha256}`), `sha256=${sha256}`, "SHA-256 digests must not be destroyed");

// Structured secrets must be redacted.
assert.equal(redactLogText(`Authorization: Bearer ${runtimeToken}`).includes(runtimeToken), false);
assert.equal(redactLogText("key sk-proj-abcdefghijklmnopqrstuvwx").includes("sk-proj-"), false);
assert.equal(redactLogText("ghp_1234567890abcdef1234567890abcdef1234").includes("ghp_"), false);
assert.equal(redactLogText("gho_1234567890abcdef1234567890abcdef1234").includes("gho_"), false);
assert.equal(redactLogText("github_pat_11ABCDEFG_1234567890abcdef1234567890").includes("github_pat_"), false);
assert.equal(redactLogText("aws=AKIAIOSFODNN7EXAMPLE").includes("AKIAIOSFODNN7EXAMPLE"), false);
assert.equal(redactLogText("slack xoxb-1234567890-1234567890-abcdef123456").includes("xoxb-"), false);
assert.equal(
  redactLogText("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c").includes("eyJhbGciOi"),
  false,
);
assert.equal(
  redactLogText("-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEF\n-----END PRIVATE KEY-----"),
  "[redacted-private-key]",
);
assert.equal(redactLogText("api_key=secret123 password=hunter2 secret=topsecret token=tok999"), "api_key=[redacted-token] password=[redacted-token] secret=[redacted-token] token=[redacted-token]");
assert.equal(redactLogText(endpoint), "[redacted-endpoint]");

// Registered runtime tokens are scrubbed even without prefixes, and stop being scrubbed once unregistered.
registerRedactedSecret(runtimeToken);
const failure = new Error(`remote request failed at ${endpoint} with ${runtimeToken}`);
failure.stack = `Error: remote request failed at ${endpoint} with ${runtimeToken}\n    at remote-control (${endpoint})`;
const emitted: string[] = [];
const originalLog = console.log;
const originalError = console.error;

console.log = (...args: unknown[]) => emitted.push(args.map(String).join(" "));
console.error = (...args: unknown[]) => emitted.push(args.map(String).join(" "));
try {
  info("remote", `paired ${runtimeToken} at ${endpoint}`, {
    token: "short-top-level-token",
    password: "short-password",
    apiKey: "my-api-key",
    hasCredential: true,
    hasSecret: false,
    hasToken: true,
    tokenCount: 4,
    filePath: unixPath,
    endpoint,
    nested: { token: "nested-secret", hasToken: true, endpoint },
  });
  error("ui", `renderer console reported ${runtimeToken} at ${endpoint}`, failure, { token: runtimeToken, endpoint });
} finally {
  unregisterRedactedSecret(runtimeToken);
  console.log = originalLog;
  console.error = originalError;
  delete process.env.OPENPETS_LOG_CONSOLE;
}

const text = emitted.join("\n");
assert.equal(text.includes(runtimeToken), false, "registered runtime tokens must not reach console logs");
assert.equal(text.includes("short-top-level-token"), false, "top-level token fields must be redacted");
assert.equal(text.includes("short-password"), false, "top-level password fields must be redacted");
assert.equal(text.includes("my-api-key"), false, "top-level apiKey fields must be redacted");
assert.equal(text.includes("nested-secret"), false, "nested sensitive fields must be redacted");
assert.equal(text.includes(endpoint), false, "remote TCP endpoints must not reach console logs");
assert.equal(text.includes("hasCredential=true"), true, "benign boolean credential metadata must be preserved");
assert.equal(text.includes("hasSecret=false"), true, "benign boolean secret metadata must be preserved");
assert.equal(text.includes("hasToken=true"), true, "benign boolean token metadata must be preserved");
assert.equal(text.includes("tokenCount=4"), true, "benign numeric token metadata must be preserved");
assert.equal(text.includes(unixPath), true, "file paths in log fields must be preserved");

console.log("Logger redaction validation passed.");
