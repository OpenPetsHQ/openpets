/**
 * Main-process IPC handlers for the v5.0.0 Unified Community Feed and reusable
 * OpenPets Studio session (`docs/feed.md`).
 *
 * Keeps raw bearer tokens, local image file paths, and community pet download
 * URL construction strictly inside the main process.
 */

import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";

import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import type { StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import type { StudioClient } from "../studio/studio-client.js";
import {
  buildSafeStudioWebUrl,
  buildShareUrl,
  STUDIO_FEED_LIMITS,
  STUDIO_PLUGIN_ID_PATTERN,
  STUDIO_PROJECT_ID_PATTERN,
  STUDIO_ROUND_ID_PATTERN,
  STUDIO_SAFE_ID_PATTERN,
  type FeedMoment,
  type ShareLinkTarget,
  type StudioAuthProviders,
  type StudioCommentTargetKind,
  type StudioHeartTargetKind,
  type StudioReportTargetKind,
  type StudioResult,
  type StudioSessionSnapshot,
} from "../studio/studio-contract.js";
import type { StudioSessionStore } from "../studio/studio-session.js";

export type ControlCenterFeedIpcChannel =
  | "openpets:studio-session-get"
  | "openpets:studio-auth-email-start"
  | "openpets:studio-auth-email-verify"
  | "openpets:studio-auth-google-start"
  | "openpets:studio-auth-logout"
  | "openpets:feed-list"
  | "openpets:feed-pet-choice-get"
  | "openpets:feed-pet-choice-vote"
  | "openpets:feed-challenges-get"
  | "openpets:feed-heart"
  | "openpets:feed-comments-list"
  | "openpets:feed-comment-add"
  | "openpets:feed-comment-delete"
  | "openpets:feed-report"
  | "openpets:feed-pick-images"
  | "openpets:feed-stage-image-bytes"
  | "openpets:feed-unstage-image"
  | "openpets:feed-moment-create"
  | "openpets:feed-moment-delete"
  | "openpets:feed-install-community-pet"
  | "openpets:feed-copy-share-link"
  | "openpets:feed-open-studio-path";

export type ControlCenterFeedIpcEvent = {
  readonly sender: { readonly id: number };
};

export type ControlCenterFeedIpcHandler = (
  event: ControlCenterFeedIpcEvent,
  ...args: unknown[]
) => unknown | Promise<unknown>;

export interface StagedFeedImageSummary {
  readonly handle: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly previewDataUrl: string;
}

interface StagedFeedImageRecord {
  readonly handle: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

export interface ControlCenterFeedOpenDialogOptions {
  readonly title: string;
  readonly properties: ("openFile" | "multiSelections")[];
  readonly filters: { readonly name: string; readonly extensions: string[] }[];
}

export interface ControlCenterFeedIpcDependencies {
  readonly registerHandle: (channel: ControlCenterFeedIpcChannel, handler: ControlCenterFeedIpcHandler) => void;
  readonly authorizeSender: (event: ControlCenterFeedIpcEvent) => void;
  readonly getOwnerForSender: (event: ControlCenterFeedIpcEvent) => unknown;
  readonly showOpenDialog: (
    owner: unknown,
    options: ControlCenterFeedOpenDialogOptions,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
  readonly readImageFile?: (path: string) => Promise<Uint8Array>;
  readonly writeClipboardText: (text: string) => void;
  readonly openExternal: (url: string) => Promise<void>;
  readonly origin?: () => string;
  readonly sessionStore: StudioSessionStore;
  readonly client: StudioClient;
  readonly installCommunityPetFromZipUrl: (
    zipUrl: string,
    validateUrl: (value: string) => void,
  ) => Promise<{ readonly petId: string; readonly displayName: string }>;
  readonly afterCommunityPetInstalled: () => void;
  readonly onVoteSucceeded?: () => void;
  readonly logger: {
    readonly debug: (message: string, fields?: Record<string, unknown>) => void;
    readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  };
}

export interface ControlCenterFeedIpcController {
  readonly clearStagedImages: () => void;
  readonly completeDesktopOAuthLink: (link: StudioAuthLinkParseResult) => Promise<StudioResult<StudioSessionSnapshot>>;
}

const maxStagedImages = 12;
const providersCacheTtlMs = 5 * 60_000;
const defaultProviders: StudioAuthProviders = { email: true, google: false };

export function detectImageFormat(bytes: Uint8Array): { readonly mimeType: string; readonly ext: string } | null {
  if (bytes.byteLength < 12) {
    return null;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39)
    && bytes[5] === 0x61
  ) {
    return { mimeType: "image/gif", ext: "gif" };
  }
  return null;
}

function sanitizeImageFilename(rawName: unknown, fallbackExt: string): string {
  const base = typeof rawName === "string" ? basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_") : "";
  const trimmed = base.slice(0, 64);
  if (trimmed.length >= 3 && trimmed.includes(".")) {
    return trimmed;
  }
  return `moment-image.${fallbackExt}`;
}

function isSafeIdForHeart(kind: StudioHeartTargetKind, id: string): boolean {
  if (kind === "plugin") {
    return STUDIO_PLUGIN_ID_PATTERN.test(id);
  }
  return STUDIO_PROJECT_ID_PATTERN.test(id);
}

function isSafeIdForComment(id: string): boolean {
  return STUDIO_PROJECT_ID_PATTERN.test(id);
}

function isHeartKind(value: unknown): value is StudioHeartTargetKind {
  return value === "moment" || value === "pet" || value === "plugin";
}

function isCommentKind(value: unknown): value is StudioCommentTargetKind {
  return value === "moment" || value === "pet";
}

function isReportKind(value: unknown): value is StudioReportTargetKind {
  return value === "moment" || value === "pet" || value === "comment";
}

function parseShareTarget(raw: unknown): ShareLinkTarget | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const input = raw as Record<string, unknown>;
  const kind = input.kind;
  if (kind === "moment" || kind === "community-pet" || kind === "catalog-pet" || kind === "plugin") {
    return typeof input.id === "string" ? { kind, id: input.id } : null;
  }
  if (kind === "pet-choice") {
    return typeof input.roundId === "string" ? { kind, roundId: input.roundId } : null;
  }
  if (kind === "challenge") {
    return typeof input.slug === "string" ? { kind, slug: input.slug } : null;
  }
  if (kind === "creator") {
    return typeof input.username === "string" ? { kind, username: input.username } : null;
  }
  return null;
}

function extractByteArray(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

export function installControlCenterFeedIpcHandlers({
  registerHandle,
  authorizeSender,
  getOwnerForSender,
  showOpenDialog,
  readImageFile = async (filePath) =>
    new Uint8Array(await readBoundedRegularFile(filePath, STUDIO_FEED_LIMITS.maxUploadBytes, "moment image")),
  writeClipboardText,
  openExternal,
  origin = marketplaceOrigin,
  sessionStore,
  client,
  installCommunityPetFromZipUrl,
  afterCommunityPetInstalled,
  onVoteSucceeded,
  logger,
}: ControlCenterFeedIpcDependencies): ControlCenterFeedIpcController {
  const stagedImages = new Map<string, StagedFeedImageRecord>();
  let cachedProviders: { readonly value: StudioAuthProviders; readonly expiresAt: number } | null = null;
  let verifiedToken: string | null = null;
  let authGeneration = 0;
  let pendingGoogleAuthGeneration: number | null = null;

  async function resolveProviders(): Promise<StudioAuthProviders> {
    if (cachedProviders && cachedProviders.expiresAt > Date.now()) {
      return cachedProviders.value;
    }
    const result = await client.getAuthProviders();
    if (result.ok) {
      cachedProviders = { value: result.data, expiresAt: Date.now() + providersCacheTtlMs };
      return result.data;
    }
    return cachedProviders?.value ?? defaultProviders;
  }

  async function buildSessionSnapshot(verifyRemote = false): Promise<StudioSessionSnapshot> {
    const providers = await resolveProviders();
    const token = sessionStore.getToken();
    if (!token) {
      verifiedToken = null;
      return {
        signedIn: false,
        encryptionAvailable: sessionStore.isEncryptionAvailable(),
        providers,
        user: null,
      };
    }

    if (verifyRemote || verifiedToken !== token) {
      const me = await client.getMe(token);
      if (me.ok) {
        if (sessionStore.updateUserIfTokenMatches(token, me.data)) {
          verifiedToken = token;
        }
      } else if (me.kind === "unauthorized") {
        if (sessionStore.clearIfTokenMatches(token)) {
          verifiedToken = null;
        }
      }
    }

    const activeToken = sessionStore.getToken();
    return {
      signedIn: activeToken !== null,
      encryptionAvailable: sessionStore.isEncryptionAvailable(),
      providers,
      user: activeToken !== null ? sessionStore.getCachedUser() : null,
    };
  }

  function stageBytes(bytes: Uint8Array, rawName: unknown): StudioResult<StagedFeedImageSummary> {
    if (bytes.byteLength === 0) {
      return { ok: false, kind: "validation", message: "Image file is empty." };
    }
    if (bytes.byteLength > STUDIO_FEED_LIMITS.maxUploadBytes) {
      return { ok: false, kind: "validation", message: "Each image must be under 10 MB." };
    }
    const detected = detectImageFormat(bytes);
    if (!detected) {
      return { ok: false, kind: "validation", message: "Images must be PNG, JPEG, WebP, or GIF." };
    }

    if (stagedImages.size >= maxStagedImages) {
      const oldestKey = stagedImages.keys().next().value;
      if (oldestKey) {
        stagedImages.delete(oldestKey);
      }
    }

    const handle = randomUUID();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const name = sanitizeImageFilename(rawName, detected.ext);
    stagedImages.set(handle, {
      handle,
      name,
      mimeType: detected.mimeType,
      bytes: copy,
    });

    const previewDataUrl = `data:${detected.mimeType};base64,${Buffer.from(copy).toString("base64")}`;
    return {
      ok: true,
      data: {
        handle,
        name,
        mimeType: detected.mimeType,
        bytes: copy.byteLength,
        previewDataUrl,
      },
    };
  }

  function requireSignedInToken(): StudioResult<string> {
    const token = sessionStore.getToken();
    if (!token) {
      return { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to continue." };
    }
    return { ok: true, data: token };
  }

  function logFailure<T>(action: string, result: StudioResult<T>): StudioResult<T> {
    if (!result.ok) {
      logger.warn("studio feed request failed", { action, kind: result.kind, message: result.message });
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // Auth & session handlers
  // -------------------------------------------------------------------------

  registerHandle("openpets:studio-session-get", async (event, rawRefresh?: unknown) => {
    authorizeSender(event);
    return buildSessionSnapshot(rawRefresh === true);
  });

  registerHandle("openpets:studio-auth-email-start", async (event, rawEmail: unknown) => {
    authorizeSender(event);
    if (!sessionStore.isEncryptionAvailable()) {
      return {
        ok: false,
        kind: "server",
        message: "Secure OS credential storage is unavailable on this system.",
      } as const;
    }
    const email = typeof rawEmail === "string" ? rawEmail.trim() : "";
    if (!email || !email.includes("@") || email.length > 254) {
      return { ok: false, kind: "validation", message: "Enter a valid email address." } as const;
    }
    authGeneration += 1;
    pendingGoogleAuthGeneration = null;
    sessionStore.clearDesktopOAuth();
    return logFailure("auth-email-start", await client.startEmailAuth(email));
  });

  registerHandle("openpets:studio-auth-email-verify", async (event, rawChallengeId: unknown, rawCode: unknown) => {
    authorizeSender(event);
    if (!sessionStore.isEncryptionAvailable()) {
      return {
        ok: false,
        kind: "server",
        message: "Secure OS credential storage is unavailable on this system.",
      } as const;
    }
    const challengeId = typeof rawChallengeId === "string" ? rawChallengeId.trim() : "";
    const code = typeof rawCode === "string" ? rawCode.trim() : "";
    if (!challengeId || challengeId.length > 128 || !/^[0-9A-Za-z-]{4,16}$/.test(code)) {
      return { ok: false, kind: "validation", message: "Enter the verification code from your email." } as const;
    }
    const attemptGen = ++authGeneration;
    pendingGoogleAuthGeneration = null;
    sessionStore.clearDesktopOAuth();
    const verified = await client.verifyEmailAuth(challengeId, code);
    if (!verified.ok) {
      return logFailure("auth-email-verify", verified);
    }
    if (attemptGen !== authGeneration) {
      void client.logout(verified.data.token).catch(() => undefined);
      return { ok: false, kind: "conflict", message: "Sign-in was superseded. Please try again." } as const;
    }
    try {
      sessionStore.save(verified.data.token, verified.data.user);
      verifiedToken = verified.data.token;
    } catch (error) {
      return {
        ok: false,
        kind: "server",
        message: error instanceof Error ? error.message : "Failed to save Studio session.",
      } as const;
    }
    logger.debug("studio email sign-in succeeded", { userId: verified.data.user.id });
    return { ok: true, data: await buildSessionSnapshot(true) } as const;
  });

  registerHandle("openpets:studio-auth-google-start", async (event) => {
    authorizeSender(event);
    if (!sessionStore.isEncryptionAvailable()) {
      return {
        ok: false,
        kind: "server",
        message: "Secure OS credential storage is unavailable on this system.",
      } as const;
    }
    const attemptGen = ++authGeneration;
    pendingGoogleAuthGeneration = attemptGen;
    const pending = sessionStore.beginDesktopOAuth();
    const started = await client.startGoogleDesktopAuth(pending.codeChallenge, pending.nonce);
    if (!started.ok) {
      if (pendingGoogleAuthGeneration === attemptGen) {
        pendingGoogleAuthGeneration = null;
        sessionStore.clearDesktopOAuth();
      }
      return logFailure("auth-google-start", started);
    }
    if (pendingGoogleAuthGeneration !== attemptGen) {
      return { ok: false, kind: "conflict", message: "Sign-in was superseded. Please try again." } as const;
    }
    try {
      await openExternal(started.data.url);
    } catch {
      if (pendingGoogleAuthGeneration === attemptGen) {
        pendingGoogleAuthGeneration = null;
        sessionStore.clearDesktopOAuth();
      }
      return { ok: false, kind: "server", message: "Unable to open your browser for Google sign-in." } as const;
    }
    logger.debug("studio Google desktop OAuth opened");
    return { ok: true, data: { started: true as const } } as const;
  });

  registerHandle("openpets:studio-auth-logout", async (event) => {
    authorizeSender(event);
    authGeneration += 1;
    pendingGoogleAuthGeneration = null;
    const token = sessionStore.getToken();
    verifiedToken = null;
    sessionStore.clear();
    if (token) {
      await client.logout(token).catch(() => undefined);
    }
    return buildSessionSnapshot(false);
  });

  // -------------------------------------------------------------------------
  // Feed, Pet Choice & Challenges
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-list", async (event, rawQuery?: unknown) => {
    authorizeSender(event);
    const before =
      rawQuery && typeof rawQuery === "object" && !Array.isArray(rawQuery)
        ? (rawQuery as Record<string, unknown>).before
        : undefined;
    const cursor = typeof before === "number" && Number.isFinite(before) && before > 0 ? Math.floor(before) : undefined;
    const result = await client.getFeed({ before: cursor, token: sessionStore.getToken() });
    return logFailure("feed-list", result);
  });

  registerHandle("openpets:feed-pet-choice-get", async (event) => {
    authorizeSender(event);
    return logFailure("pet-choice-get", await client.getPetChoice(sessionStore.getToken()));
  });

  registerHandle("openpets:feed-pet-choice-vote", async (event, rawRoundId: unknown, rawCandidate: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (typeof rawRoundId !== "string" || !STUDIO_ROUND_ID_PATTERN.test(rawRoundId)) {
      return { ok: false, kind: "validation", message: "Invalid voting round." } as const;
    }
    if (typeof rawCandidate !== "number" || !Number.isInteger(rawCandidate) || rawCandidate < 0 || rawCandidate > 100) {
      return { ok: false, kind: "validation", message: "Choose one of this week's pets." } as const;
    }
    const result = logFailure("pet-choice-vote", await client.votePetChoice(auth.data, rawRoundId, rawCandidate));
    if (result.ok) {
      onVoteSucceeded?.();
    }
    return result;
  });

  registerHandle("openpets:feed-challenges-get", async (event) => {
    authorizeSender(event);
    return logFailure("challenges-get", await client.getChallenges(sessionStore.getToken()));
  });

  // -------------------------------------------------------------------------
  // Hearts, Comments & Reports
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-heart", async (event, rawInput: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid heart request." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    if (!isHeartKind(input.kind) || typeof input.id !== "string" || !isSafeIdForHeart(input.kind, input.id) || typeof input.on !== "boolean") {
      return { ok: false, kind: "validation", message: "Invalid heart request." } as const;
    }
    return logFailure("heart", await client.setHeart(auth.data, input.kind, input.id, input.on));
  });

  registerHandle("openpets:feed-comments-list", async (event, rawInput: unknown) => {
    authorizeSender(event);
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid comments request." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    if (!isCommentKind(input.kind) || typeof input.id !== "string" || !isSafeIdForComment(input.id)) {
      return { ok: false, kind: "validation", message: "Invalid comments request." } as const;
    }
    return logFailure("comments-list", await client.getComments(input.kind, input.id, sessionStore.getToken()));
  });

  registerHandle("openpets:feed-comment-add", async (event, rawInput: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid comment payload." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const body = typeof input.body === "string" ? input.body.trim() : "";
    const parentId = typeof input.parentId === "string" && STUDIO_PROJECT_ID_PATTERN.test(input.parentId) ? input.parentId : undefined;
    if (
      !isCommentKind(input.kind)
      || typeof input.id !== "string"
      || !isSafeIdForComment(input.id)
      || body.length < STUDIO_FEED_LIMITS.commentMin
      || body.length > STUDIO_FEED_LIMITS.commentMax
    ) {
      return { ok: false, kind: "validation", message: "Write a comment before sending." } as const;
    }
    return logFailure("comment-add", await client.addComment(auth.data, { kind: input.kind, id: input.id, body, parentId }));
  });

  registerHandle("openpets:feed-comment-delete", async (event, rawCommentId: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (typeof rawCommentId !== "string" || !STUDIO_PROJECT_ID_PATTERN.test(rawCommentId)) {
      return { ok: false, kind: "validation", message: "Invalid comment id." } as const;
    }
    return logFailure("comment-delete", await client.deleteComment(auth.data, rawCommentId));
  });

  registerHandle("openpets:feed-report", async (event, rawInput: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid report request." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, STUDIO_FEED_LIMITS.maxReportReasonLength) : "";
    if (!isReportKind(input.kind) || typeof input.id !== "string" || !STUDIO_PROJECT_ID_PATTERN.test(input.id) || !reason) {
      return { ok: false, kind: "validation", message: "Choose a report reason." } as const;
    }
    return logFailure("report", await client.report(auth.data, input.kind, input.id, reason));
  });

  // -------------------------------------------------------------------------
  // Tweet-simple Quick Post & staged attachments
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-pick-images", async (event, rawRemaining?: unknown) => {
    authorizeSender(event);
    const remaining =
      typeof rawRemaining === "number" && Number.isInteger(rawRemaining)
        ? Math.min(STUDIO_FEED_LIMITS.maxImagesPerMoment, Math.max(1, rawRemaining))
        : STUDIO_FEED_LIMITS.maxImagesPerMoment;

    const picked = await showOpenDialog(getOwnerForSender(event), {
      title: "Choose photos for your Moment",
      properties: remaining > 1 ? ["openFile", "multiSelections"] : ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { ok: true, data: [] as readonly StagedFeedImageSummary[] } as const;
    }

    const staged: StagedFeedImageSummary[] = [];
    const rollbackBatch = () => {
      for (const item of staged) {
        stagedImages.delete(item.handle);
      }
    };
    for (const filePath of picked.filePaths.slice(0, remaining)) {
      let bytes: Uint8Array;
      try {
        bytes = await readImageFile(filePath);
      } catch (error) {
        rollbackBatch();
        const message =
          error instanceof Error && /exceeds|size|limit/i.test(error.message)
            ? "Each image must be under 10 MB."
            : "Could not read one of the selected image files.";
        return { ok: false, kind: "validation", message } as const;
      }
      const result = stageBytes(bytes, basename(filePath));
      if (!result.ok) {
        rollbackBatch();
        return result;
      }
      staged.push(result.data);
    }
    return { ok: true, data: staged } as const;
  });

  registerHandle("openpets:feed-stage-image-bytes", async (event, rawInput: unknown) => {
    authorizeSender(event);
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid image payload." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const bytes = extractByteArray(input.bytes);
    if (!bytes) {
      return { ok: false, kind: "validation", message: "Invalid image bytes." } as const;
    }
    return stageBytes(bytes, input.name);
  });

  registerHandle("openpets:feed-unstage-image", (event, rawHandle: unknown) => {
    authorizeSender(event);
    if (typeof rawHandle === "string") {
      stagedImages.delete(rawHandle);
    }
    return { ok: true as const };
  });

  registerHandle("openpets:feed-moment-create", async (event, rawInput: unknown): Promise<StudioResult<{ readonly moment: FeedMoment; readonly shareUrl: string }>> => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid Moment payload." };
    }
    const input = rawInput as Record<string, unknown>;
    const caption = typeof input.caption === "string" ? input.caption.trim() : "";
    if (caption.length > STUDIO_FEED_LIMITS.captionMax) {
      return { ok: false, kind: "validation", message: `Caption must be under ${STUDIO_FEED_LIMITS.captionMax} characters.` };
    }

    const rawHandles = Array.isArray(input.attachmentHandles) ? input.attachmentHandles : [];
    if (rawHandles.length > STUDIO_FEED_LIMITS.maxImagesPerMoment) {
      return { ok: false, kind: "validation", message: `Attach up to ${STUDIO_FEED_LIMITS.maxImagesPerMoment} images.` };
    }
    const records: StagedFeedImageRecord[] = [];
    for (const handle of rawHandles) {
      if (typeof handle !== "string") {
        return { ok: false, kind: "validation", message: "Invalid image attachment." };
      }
      const found = stagedImages.get(handle);
      if (!found) {
        return { ok: false, kind: "validation", message: "One of your attached images expired. Please re-attach it." };
      }
      records.push(found);
    }

    const pets: Array<{ readonly ref: { readonly source: "catalog" | "community"; readonly id: string } }> = [];
    if (input.petRef && typeof input.petRef === "object" && !Array.isArray(input.petRef)) {
      const refObj = input.petRef as Record<string, unknown>;
      const source = refObj.source === "catalog" || refObj.source === "community" ? refObj.source : null;
      const petId = typeof refObj.id === "string" ? refObj.id.trim() : "";
      if (source && STUDIO_SAFE_ID_PATTERN.test(petId)) {
        pets.push({ ref: { source, id: petId } });
      }
    }

    if (!caption && records.length === 0 && pets.length === 0) {
      return { ok: false, kind: "validation", message: "Write a caption, add a screenshot, or tag a pet before posting." };
    }

    const uploadedIds: string[] = [];
    for (const record of records) {
      const uploaded = await client.uploadImage(auth.data, record.bytes, record.name, record.mimeType);
      if (!uploaded.ok) {
        return logFailure("moment-upload", uploaded);
      }
      uploadedIds.push(uploaded.data.id);
    }

    const created = await client.createMoment(auth.data, {
      caption,
      images: uploadedIds,
      pets,
    });
    if (!created.ok) {
      return logFailure("moment-create", created);
    }

    for (const record of records) {
      stagedImages.delete(record.handle);
    }
    logger.debug("studio moment posted", { momentId: created.data.id, images: uploadedIds.length, pets: pets.length });
    return {
      ok: true,
      data: {
        moment: created.data,
        shareUrl: buildShareUrl({ kind: "moment", id: created.data.id }),
      },
    };
  });

  registerHandle("openpets:feed-moment-delete", async (event, rawMomentId: unknown) => {
    authorizeSender(event);
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (typeof rawMomentId !== "string" || !STUDIO_PROJECT_ID_PATTERN.test(rawMomentId)) {
      return { ok: false, kind: "validation", message: "Invalid moment id." } as const;
    }
    return logFailure("moment-delete", await client.deleteMoment(auth.data, rawMomentId));
  });

  // -------------------------------------------------------------------------
  // 1-click Community Pet Install, Share Links & Studio Web Links
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-install-community-pet", async (event, rawProjectId: unknown) => {
    authorizeSender(event);
    if (typeof rawProjectId !== "string" || !STUDIO_PROJECT_ID_PATTERN.test(rawProjectId)) {
      return { ok: false, kind: "validation", message: "Invalid community pet id." } as const;
    }

    let expectedOrigin: string;
    let downloadUrl: URL;
    try {
      expectedOrigin = new URL(origin()).origin;
      downloadUrl = new URL(`/api/community/${encodeURIComponent(rawProjectId)}/download`, expectedOrigin);
    } catch {
      return { ok: false, kind: "server", message: "Invalid Studio API origin." } as const;
    }

    const validateUrl = (candidate: string): void => {
      const parsed = new URL(candidate);
      if (parsed.origin !== expectedOrigin || parsed.pathname !== downloadUrl.pathname || parsed.username || parsed.password) {
        throw new Error("Community pet download URL redirected outside Studio.");
      }
    };

    try {
      const installed = await installCommunityPetFromZipUrl(downloadUrl.href, validateUrl);
      afterCommunityPetInstalled();
      logger.debug("community pet installed from feed", { projectId: rawProjectId, petId: installed.petId });
      return { ok: true, data: installed } as const;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to install community pet.";
      logger.warn("community pet install failed", { projectId: rawProjectId, message });
      return { ok: false, kind: "server", message } as const;
    }
  });

  registerHandle("openpets:feed-copy-share-link", (event, rawTarget: unknown) => {
    authorizeSender(event);
    const target = parseShareTarget(rawTarget);
    if (!target) {
      return { ok: false, kind: "validation", message: "Invalid share target." } as const;
    }
    try {
      const url = buildShareUrl(target);
      writeClipboardText(url);
      return { ok: true, data: { url } } as const;
    } catch (error) {
      return {
        ok: false,
        kind: "validation",
        message: error instanceof Error ? error.message : "Invalid share link.",
      } as const;
    }
  });

  registerHandle("openpets:feed-open-studio-path", async (event, rawPath: unknown) => {
    authorizeSender(event);
    const url = buildSafeStudioWebUrl(rawPath);
    logger.debug("studio web path opened", { url });
    await openExternal(url);
    return { ok: true as const };
  });

  // -------------------------------------------------------------------------
  // Controller API for lifecycle/window hooks
  // -------------------------------------------------------------------------

  return {
    clearStagedImages() {
      stagedImages.clear();
    },

    async completeDesktopOAuthLink(linkResult: StudioAuthLinkParseResult): Promise<StudioResult<StudioSessionSnapshot>> {
      if (!linkResult.ok) {
        return { ok: false, kind: "validation", message: linkResult.reason };
      }
      if (!sessionStore.isEncryptionAvailable()) {
        return { ok: false, kind: "server", message: "Secure OS credential storage is unavailable on this system." };
      }
      const pending = sessionStore.consumeDesktopOAuth(linkResult.link.nonce);
      if (!pending || pendingGoogleAuthGeneration !== authGeneration) {
        return { ok: false, kind: "validation", message: "That sign-in session expired or did not match. Please try again." };
      }
      const attemptGen = pendingGoogleAuthGeneration;
      pendingGoogleAuthGeneration = null;
      const exchanged = await client.exchangeDesktopAuthCode(linkResult.link.code, pending.codeVerifier);
      if (!exchanged.ok) {
        return logFailure("auth-desktop-exchange", exchanged);
      }
      if (attemptGen !== authGeneration) {
        void client.logout(exchanged.data.token).catch(() => undefined);
        return { ok: false, kind: "conflict", message: "Sign-in was superseded. Please try again." };
      }
      try {
        sessionStore.save(exchanged.data.token, exchanged.data.user);
        verifiedToken = exchanged.data.token;
      } catch (error) {
        return {
          ok: false,
          kind: "server",
          message: error instanceof Error ? error.message : "Failed to save Studio session.",
        };
      }
      logger.debug("studio Google desktop sign-in completed", { userId: exchanged.data.user.id });
      return { ok: true, data: await buildSessionSnapshot(true) };
    },
  };
}
