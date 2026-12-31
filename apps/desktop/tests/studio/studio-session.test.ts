import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createPkceChallenge,
  ElectronStudioSessionStore,
  type StudioSessionCrypto,
} from "../../src/studio/studio-session.js";

const mockCrypto: StudioSessionCrypto = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(`ENC:${value}`, "utf8"),
  decryptString: (bytes) => {
    const raw = bytes.toString("utf8");
    if (!raw.startsWith("ENC:")) throw new Error("corrupt");
    return raw.slice(4);
  },
};

const tempDir = mkdtempSync(join(tmpdir(), "openpets-studio-session-"));
try {
  let nowMs = 1_000_000;
  let notifications = 0;

  const store = new ElectronStudioSessionStore(tempDir, {
    crypto: mockCrypto,
    now: () => nowMs,
  });
  const unsub = store.subscribe(() => {
    notifications += 1;
  });

  assert.equal(store.getToken(), null);
  assert.equal(store.getCachedUser(), null);

  store.save("tok_secret_123", {
    id: "usr_1",
    username: "alvin",
    displayName: "Alvin",
    avatarUrl: "https://studio-api.openpets.dev/api/creators/alvin/avatar.webp",
    admin: false,
  });
  assert.equal(notifications, 1);

  // Fresh instance reads back encrypted session from disk
  const reloaded = new ElectronStudioSessionStore(tempDir, { crypto: mockCrypto });
  assert.equal(reloaded.getToken(), "tok_secret_123");
  assert.equal(reloaded.getCachedUser()?.username, "alvin");

  // Update cached profile preserves token
  store.updateUser({
    id: "usr_1",
    username: "alvin",
    displayName: "Alvin Updated",
    avatarUrl: null,
    admin: true,
  });
  assert.equal(store.getCachedUser()?.displayName, "Alvin Updated");
  assert.equal(store.getCachedUser()?.admin, true);
  assert.equal(store.getToken(), "tok_secret_123");

  // PKCE flow: challenge matches verifier, wrong nonce rejected, single-use, expires
  const pending = store.beginDesktopOAuth();
  assert.equal(createPkceChallenge(pending.codeVerifier), pending.codeChallenge);
  assert.equal(store.consumeDesktopOAuth("wrong-nonce"), null);
  const consumed = store.consumeDesktopOAuth(pending.nonce);
  assert.equal(consumed?.codeVerifier, pending.codeVerifier);
  // Single-use: second consume returns null
  assert.equal(store.consumeDesktopOAuth(pending.nonce), null);

  // Expiry check
  const expiring = store.beginDesktopOAuth();
  nowMs += 11 * 60_000;
  assert.equal(store.consumeDesktopOAuth(expiring.nonce), null);

  // Clear deletes token and notifies
  store.clear();
  assert.equal(store.getToken(), null);
  assert.equal(new ElectronStudioSessionStore(tempDir, { crypto: mockCrypto }).getToken(), null);
  unsub();

  // Unavailable encryption refuses save
  const lockedStore = new ElectronStudioSessionStore(tempDir, {
    crypto: {
      isEncryptionAvailable: () => false,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => "",
    },
  });
  assert.throws(() => lockedStore.save("tok_1", { id: "u", username: "u", displayName: "u", avatarUrl: null, admin: false }));
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("studio-session tests passed");
