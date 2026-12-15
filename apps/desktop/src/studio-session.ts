/**
 * Main-process owner for OpenPets Studio authentication sessions.
 *
 * Persists the Studio bearer token encrypted with Electron `safeStorage`
 * (mirroring `ElectronTeamCredentialStore` in `team-state.ts`) and owns the
 * short-lived in-memory PKCE verifier/nonce state for Google desktop sign-in.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { StudioAccountSummary } from "./studio-contract.js";

export const studioSessionFileName = "openpets-studio-session.bin";
const pkceTtlMs = 10 * 60_000;

export interface StoredStudioSession {
  readonly token: string;
  readonly user: StudioAccountSummary;
}

export interface PendingDesktopOAuth {
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly nonce: string;
  readonly expiresAt: number;
}

export interface StudioSessionCrypto {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export interface StudioSessionStore {
  isEncryptionAvailable(): boolean;
  getToken(): string | null;
  getCachedUser(): StudioAccountSummary | null;
  save(token: string, user: StudioAccountSummary): void;
  updateUser(user: StudioAccountSummary): void;
  updateUserIfTokenMatches(expectedToken: string, user: StudioAccountSummary): boolean;
  clear(): void;
  clearIfTokenMatches(expectedToken: string): boolean;
  beginDesktopOAuth(): PendingDesktopOAuth;
  consumeDesktopOAuth(nonce: string): PendingDesktopOAuth | null;
  clearDesktopOAuth(): void;
  subscribe(listener: () => void): () => void;
}

function getElectronSafeStorage(): StudioSessionCrypto {
  const electron = createRequire(import.meta.url)("electron") as typeof import("electron");
  return electron.safeStorage;
}

function writeAtomicBytes(path: string, bytes: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, bytes, { mode: 0o600 });
  renameSync(temp, path);
}

function parseStoredPayload(rawText: string): StoredStudioSession | null {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (typeof parsed.token !== "string" || !parsed.token.trim()) {
      return null;
    }
    const user = parsed.user as Record<string, unknown> | undefined;
    if (
      !user
      || typeof user !== "object"
      || typeof user.id !== "string"
      || typeof user.username !== "string"
      || typeof user.displayName !== "string"
    ) {
      return null;
    }
    const avatarUrl = typeof user.avatarUrl === "string" ? user.avatarUrl : null;
    return {
      token: parsed.token.trim(),
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl,
      },
    };
  } catch {
    return null;
  }
}

export function createPkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

function buildPendingOAuth(now: () => number): PendingDesktopOAuth {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createPkceChallenge(codeVerifier);
  const nonce = randomBytes(24).toString("base64url");
  return {
    codeVerifier,
    codeChallenge,
    nonce,
    expiresAt: now() + pkceTtlMs,
  };
}

export class ElectronStudioSessionStore implements StudioSessionStore {
  readonly path: string;
  private readonly crypto: StudioSessionCrypto;
  private readonly now: () => number;
  private cached: StoredStudioSession | null | undefined = undefined;
  private pendingOAuth: PendingDesktopOAuth | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    userDataPath: string,
    options: {
      readonly crypto?: StudioSessionCrypto;
      readonly now?: () => number;
    } = {},
  ) {
    this.path = join(userDataPath, studioSessionFileName);
    this.crypto = options.crypto ?? getElectronSafeStorage();
    this.now = options.now ?? Date.now;
  }

  isEncryptionAvailable(): boolean {
    try {
      return this.crypto.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private ensureLoaded(): StoredStudioSession | null {
    if (this.cached !== undefined) {
      return this.cached;
    }
    if (!existsSync(this.path)) {
      this.cached = null;
      return null;
    }
    if (!this.isEncryptionAvailable()) {
      this.cached = null;
      return null;
    }
    try {
      const decrypted = this.crypto.decryptString(readFileSync(this.path));
      this.cached = parseStoredPayload(decrypted);
    } catch {
      this.cached = null;
    }
    return this.cached;
  }

  getToken(): string | null {
    return this.ensureLoaded()?.token ?? null;
  }

  getCachedUser(): StudioAccountSummary | null {
    const user = this.ensureLoaded()?.user;
    return user ? { ...user } : null;
  }

  save(token: string, user: StudioAccountSummary): void {
    const normalizedToken = token.trim();
    if (!normalizedToken) {
      throw new Error("Studio session token must not be empty.");
    }
    if (!this.isEncryptionAvailable()) {
      throw new Error("Secure OS credential storage is unavailable on this system.");
    }
    const payload: StoredStudioSession = {
      token: normalizedToken,
      user: { ...user },
    };
    const encrypted = this.crypto.encryptString(JSON.stringify(payload));
    writeAtomicBytes(this.path, encrypted);
    this.cached = payload;
    this.pendingOAuth = null;
    this.notify();
  }

  updateUser(user: StudioAccountSummary): void {
    const current = this.ensureLoaded();
    if (!current) {
      return;
    }
    if (
      current.user.id === user.id
      && current.user.username === user.username
      && current.user.displayName === user.displayName
      && current.user.avatarUrl === user.avatarUrl
    ) {
      return;
    }
    this.save(current.token, user);
  }

  updateUserIfTokenMatches(expectedToken: string, user: StudioAccountSummary): boolean {
    const current = this.ensureLoaded();
    if (!current || current.token !== expectedToken) {
      return false;
    }
    this.updateUser(user);
    return true;
  }

  clear(): void {
    const hadSession = this.ensureLoaded() !== null || existsSync(this.path);
    this.cached = null;
    this.pendingOAuth = null;
    try {
      rmSync(this.path, { force: true });
    } catch {
      // Best-effort cleanup of local encrypted token file.
    }
    if (hadSession) {
      this.notify();
    }
  }

  clearIfTokenMatches(expectedToken: string): boolean {
    const current = this.ensureLoaded();
    if (!current || current.token !== expectedToken) {
      return false;
    }
    this.clear();
    return true;
  }

  beginDesktopOAuth(): PendingDesktopOAuth {
    const pending = buildPendingOAuth(this.now);
    this.pendingOAuth = pending;
    return pending;
  }

  consumeDesktopOAuth(nonce: string): PendingDesktopOAuth | null {
    const current = this.pendingOAuth;
    if (!current) {
      return null;
    }
    if (current.expiresAt <= this.now()) {
      this.pendingOAuth = null;
      return null;
    }
    if (current.nonce !== nonce) {
      return null;
    }
    this.pendingOAuth = null;
    return current;
  }

  clearDesktopOAuth(): void {
    this.pendingOAuth = null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export class MemoryStudioSessionStore implements StudioSessionStore {
  private session: StoredStudioSession | null = null;
  private pendingOAuth: PendingDesktopOAuth | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly encryptionAvailable: boolean;
  private readonly now: () => number;

  constructor(options: { readonly encryptionAvailable?: boolean; readonly now?: () => number } = {}) {
    this.encryptionAvailable = options.encryptionAvailable ?? true;
    this.now = options.now ?? Date.now;
  }

  isEncryptionAvailable(): boolean {
    return this.encryptionAvailable;
  }

  getToken(): string | null {
    return this.session?.token ?? null;
  }

  getCachedUser(): StudioAccountSummary | null {
    return this.session ? { ...this.session.user } : null;
  }

  save(token: string, user: StudioAccountSummary): void {
    if (!this.encryptionAvailable) {
      throw new Error("Secure OS credential storage is unavailable on this system.");
    }
    const normalizedToken = token.trim();
    if (!normalizedToken) {
      throw new Error("Studio session token must not be empty.");
    }
    this.session = { token: normalizedToken, user: { ...user } };
    this.pendingOAuth = null;
    this.notify();
  }

  updateUser(user: StudioAccountSummary): void {
    if (!this.session) return;
    this.session = { token: this.session.token, user: { ...user } };
    this.notify();
  }

  updateUserIfTokenMatches(expectedToken: string, user: StudioAccountSummary): boolean {
    if (!this.session || this.session.token !== expectedToken) {
      return false;
    }
    this.updateUser(user);
    return true;
  }

  clear(): void {
    const had = this.session !== null;
    this.session = null;
    this.pendingOAuth = null;
    if (had) {
      this.notify();
    }
  }

  clearIfTokenMatches(expectedToken: string): boolean {
    if (!this.session || this.session.token !== expectedToken) {
      return false;
    }
    this.clear();
    return true;
  }

  beginDesktopOAuth(): PendingDesktopOAuth {
    const pending = buildPendingOAuth(this.now);
    this.pendingOAuth = pending;
    return pending;
  }

  consumeDesktopOAuth(nonce: string): PendingDesktopOAuth | null {
    const current = this.pendingOAuth;
    if (!current) return null;
    if (current.expiresAt <= this.now()) {
      this.pendingOAuth = null;
      return null;
    }
    if (current.nonce !== nonce) return null;
    this.pendingOAuth = null;
    return current;
  }

  clearDesktopOAuth(): void {
    this.pendingOAuth = null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
