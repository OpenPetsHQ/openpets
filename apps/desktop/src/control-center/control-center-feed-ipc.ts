/**
 * Main-process IPC handlers for the v5.0.0 Unified Community Feed and reusable
 * OpenPets Studio session (`docs/feed.md`).
 *
 * Keeps raw bearer tokens, local image file paths, and community pet download
 * URL construction strictly inside the main process.
 */

import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import type {
  ControlCenterIpcSenderEvent,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import type { StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import { createCommunityGallery } from "../studio/community-gallery.js";
import { isPostBackdropId, isPostPoseId, type PostPoseId } from "../studio/post-picture.js";
import { isProfileCoverTemplateId, type ProfileCoverTemplateId } from "../studio/profile-cover-templates.js";
import type { StudioClient } from "../studio/studio-client.js";
import {
  buildSafeStudioWebUrl,
  buildShareUrl,
  STUDIO_CHALLENGE_SLUG_PATTERN,
  STUDIO_FEED_LIMITS,
  STUDIO_PROJECT_ID_PATTERN,
  STUDIO_ROUND_ID_PATTERN,
  STUDIO_SAFE_ID_PATTERN,
  STUDIO_USERNAME_PATTERN,
  parseFeaturedPetTarget,
  isLeaderboardId,
  type FeedMoment,
  type StudioAccountSummary,
  type StudioAuthProviders,
  type StudioProfilePreferencesInput,
  type StudioResult,
  type StudioSessionSnapshot,
} from "../studio/studio-contract.js";
import type { StudioSessionStore } from "../studio/studio-session.js";
import {
  detectImageFormat,
  extractByteArray,
  isCommentKind,
  isHeartKind,
  isReportKind,
  isSafeIdForComment,
  isSafeIdForHeart,
  isSafeIdForReport,
  parseShareTarget,
  readBoundedUserPickedFile,
  sanitizeImageFilename,
} from "./control-center-feed-helpers.js";

export { detectImageFormat };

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
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getOwnerForSender: (event: ControlCenterIpcSenderEvent) => unknown;
  readonly showOpenDialog: (
    owner: unknown,
    options: ControlCenterFeedOpenDialogOptions,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
  readonly readImageFile?: (path: string) => Promise<Uint8Array>;
  readonly readCoverTemplate: (id: ProfileCoverTemplateId) => Promise<Uint8Array>;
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

export function installControlCenterFeedIpcHandlers({
  registerHandle,
  getOwnerForSender,
  showOpenDialog,
  readImageFile = (filePath) =>
    readBoundedUserPickedFile(filePath, STUDIO_FEED_LIMITS.maxUploadBytes, "moment image"),
  readCoverTemplate,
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
  const communityGallery = createCommunityGallery({ client, logger });
  let cachedProviders: { readonly value: StudioAuthProviders; readonly expiresAt: number } | null = null;
  let verifiedToken: string | null = null;
  let authGeneration = 0;
  let pendingGoogleAuthGeneration: number | null = null;
  let pendingNewAccountToken: string | null = null;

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

  async function buildSessionSnapshot(
    verifyRemote = false,
    newAccount = false,
    consumePendingNewAccount = false,
  ): Promise<StudioSessionSnapshot> {
    const providers = await resolveProviders();
    const token = sessionStore.getToken();
    if (!token) {
      verifiedToken = null;
      pendingNewAccountToken = null;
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
    let emitNewAccount = newAccount;
    if (consumePendingNewAccount && activeToken !== null && pendingNewAccountToken === activeToken) {
      emitNewAccount = true;
      pendingNewAccountToken = null;
    }
    return {
      signedIn: activeToken !== null,
      encryptionAvailable: sessionStore.isEncryptionAvailable(),
      providers,
      user: activeToken !== null ? sessionStore.getCachedUser() : null,
      ...(emitNewAccount ? { newAccount: true } : {}),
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

  registerHandle("openpets:studio-session-get", async (_event, rawRefresh?: unknown) => {
    return buildSessionSnapshot(rawRefresh === true, false, true);
  });

  registerHandle("openpets:studio-auth-email-start", async (_event, rawEmail: unknown) => {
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

  registerHandle("openpets:studio-auth-email-verify", async (_event, rawChallengeId: unknown, rawCode: unknown) => {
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
    return { ok: true, data: await buildSessionSnapshot(true, verified.data.newAccount) } as const;
  });

  registerHandle("openpets:studio-auth-google-start", async () => {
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

  registerHandle("openpets:studio-auth-logout", async () => {
    authGeneration += 1;
    pendingGoogleAuthGeneration = null;
    pendingNewAccountToken = null;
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

  registerHandle("openpets:feed-list", async (_event, rawQuery?: unknown) => {
    const before =
      rawQuery && typeof rawQuery === "object" && !Array.isArray(rawQuery)
        ? (rawQuery as Record<string, unknown>).before
        : undefined;
    const cursor = typeof before === "number" && Number.isFinite(before) && before > 0 ? Math.floor(before) : undefined;
    const result = await client.getFeed({ before: cursor, token: sessionStore.getToken() });
    return logFailure("feed-list", result);
  });

  registerHandle("openpets:feed-pet-choice-get", async () => {
    return logFailure("pet-choice-get", await client.getPetChoice(sessionStore.getToken()));
  });

  registerHandle("openpets:feed-pet-choice-vote", async (_event, rawRoundId: unknown, rawCandidate: unknown) => {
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

  registerHandle("openpets:feed-challenges-get", async (_event, rawOptions?: unknown) => {
    const surface =
      rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions)
        && (rawOptions as Record<string, unknown>).surface === "plugins"
        ? "plugins"
        : "community";
    return logFailure("challenges-get", await client.getChallenges(sessionStore.getToken(), { surface }));
  });

  registerHandle("openpets:feed-challenge-get", async (_event, rawSlug: unknown, rawOptions?: unknown) => {
    const slug = typeof rawSlug === "string" ? rawSlug.trim().toLowerCase() : "";
    if (!STUDIO_CHALLENGE_SLUG_PATTERN.test(slug)) {
      return { ok: false, kind: "validation", message: "Invalid challenge slug." } as const;
    }
    const opts = rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions)
      ? (rawOptions as Record<string, unknown>)
      : {};
    const sort = opts.sort === "newest" ? "newest" : "hearts";
    const offset = typeof opts.offset === "number" && Number.isFinite(opts.offset) && opts.offset > 0
      ? Math.floor(opts.offset)
      : undefined;
    const result = logFailure(
      "challenge-get",
      await client.getChallenge(slug, { token: sessionStore.getToken(), sort, offset }),
    );
    const signedInUser = sessionStore.getCachedUser();
    if (result.ok && signedInUser && result.data.winner?.user.username === signedInUser.username) {
      onVoteSucceeded?.();
    }
    return result;
  });

  registerHandle("openpets:feed-challenge-enter", async (_event, rawSlug: unknown, rawKind: unknown, rawId: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    const slug = typeof rawSlug === "string" ? rawSlug.trim().toLowerCase() : "";
    const kind = rawKind === "pet" || rawKind === "moment" ? rawKind : null;
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (!STUDIO_CHALLENGE_SLUG_PATTERN.test(slug) || !kind || !STUDIO_PROJECT_ID_PATTERN.test(id)) {
      return { ok: false, kind: "validation", message: "Invalid challenge entry." } as const;
    }
    return logFailure("challenge-enter", await client.enterChallenge(auth.data, slug, kind, id));
  });

  registerHandle(
    "openpets:feed-challenge-photo",
    async (_event, rawSlug: unknown, rawHandle: unknown, rawCaption: unknown) => {
      const auth = requireSignedInToken();
      if (!auth.ok) return auth;
      const slug = typeof rawSlug === "string" ? rawSlug.trim().toLowerCase() : "";
      const handle = typeof rawHandle === "string" ? rawHandle : "";
      const caption = typeof rawCaption === "string" ? rawCaption.trim() : "";
      if (!STUDIO_CHALLENGE_SLUG_PATTERN.test(slug)) {
        return { ok: false, kind: "validation", message: "Invalid challenge slug." } as const;
      }
      if (caption.length > STUDIO_FEED_LIMITS.captionMax) {
        return { ok: false, kind: "validation", message: `Caption must be under ${STUDIO_FEED_LIMITS.captionMax} characters.` } as const;
      }
      const record = stagedImages.get(handle);
      if (!record) {
        return { ok: false, kind: "validation", message: "That photo expired. Please choose it again." } as const;
      }
      const uploaded = await client.uploadImage(auth.data, record.bytes, record.name, record.mimeType);
      if (!uploaded.ok) {
        return logFailure("challenge-photo-upload", uploaded);
      }
      const posted = await client.postChallengePhoto(auth.data, slug, uploaded.data.id, caption);
      if (!posted.ok) {
        return logFailure("challenge-photo-post", posted);
      }
      stagedImages.delete(handle);
      return posted;
    },
  );

  // -------------------------------------------------------------------------
  // Creator Profiles, Profile Images & Notifications
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-creator-profile-get", async (_event, rawUsername: unknown) => {
    const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
    if (!STUDIO_USERNAME_PATTERN.test(username)) {
      return { ok: false, kind: "validation", message: "Invalid username." } as const;
    }
    return logFailure("creator-profile-get", await client.getCreatorProfile(username, sessionStore.getToken()));
  });

  registerHandle("openpets:feed-creator-moments-get", async (_event, rawUsername: unknown, rawOptions?: unknown) => {
    const username = typeof rawUsername === "string" ? rawUsername.trim().toLowerCase() : "";
    if (!STUDIO_USERNAME_PATTERN.test(username)) {
      return { ok: false, kind: "validation", message: "Invalid username." } as const;
    }
    const rawBefore =
      rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions)
        ? (rawOptions as Record<string, unknown>).before
        : undefined;
    const before = typeof rawBefore === "number" && Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : undefined;
    return logFailure("creator-moments-get", await client.getCreatorMoments(username, { token: sessionStore.getToken(), before }));
  });

  registerHandle("openpets:feed-leaderboard-get", async (_event, rawBoard: unknown, rawPeriod: unknown) => {
    const board = isLeaderboardId(rawBoard) ? rawBoard : "makers";
    const period = rawPeriod === "all" ? "all" : "week";
    return logFailure("leaderboard-get", await client.getLeaderboard(board, period, sessionStore.getToken()));
  });

  registerHandle("openpets:studio-profile-update", async (_event, rawInput: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid profile update." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    if (typeof input.displayName === "string") {
      payload.displayName = input.displayName.trim().slice(0, STUDIO_FEED_LIMITS.displayNameMax);
    }
    if (typeof input.username === "string") {
      const wanted = input.username.trim().toLowerCase();
      if (!STUDIO_USERNAME_PATTERN.test(wanted)) {
        return {
          ok: false,
          kind: "validation",
          message: "Use 3 to 24 lowercase letters, numbers, - or _.",
        } as const;
      }
      payload.username = wanted;
    }
    if (typeof input.bio === "string") {
      payload.bio = input.bio.trim().slice(0, STUDIO_FEED_LIMITS.bioMax);
    }
    if (input.cover === "") {
      payload.cover = "";
    }
    const validateRef = (raw: unknown, allowOutfit: boolean) => {
      if (raw === null) return null;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
      const rec = raw as Record<string, unknown>;
      const source = rec.source === "catalog" || rec.source === "community" || rec.source === "own" ? rec.source : null;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      if (!source || !STUDIO_SAFE_ID_PATTERN.test(id)) return undefined;
      if (allowOutfit && typeof rec.outfitId === "string" && rec.outfitId.trim()) {
        return { source, id, outfitId: rec.outfitId.trim().toLowerCase() };
      }
      return { source, id };
    };
    if ("avatarPet" in input) {
      const parsed = validateRef(input.avatarPet, false);
      if (parsed === undefined) {
        return { ok: false, kind: "validation", message: "Invalid avatar pet selection." } as const;
      }
      payload.avatarPet = parsed;
    }
    if ("companion" in input) {
      const parsed = validateRef(input.companion, true);
      if (parsed === undefined) {
        return { ok: false, kind: "validation", message: "Invalid companion selection." } as const;
      }
      payload.companion = parsed;
    }
    const updated = await client.updateProfilePreferences(auth.data, payload as StudioProfilePreferencesInput);
    return applyAccountUpdate("studio-profile-update", auth.data, updated);
  });

  async function applyAccountUpdate(
    scope: string,
    token: string,
    updated: StudioResult<StudioAccountSummary>,
  ): Promise<StudioResult<StudioSessionSnapshot>> {
    if (!updated.ok) {
      return logFailure(scope, updated);
    }
    sessionStore.updateUserIfTokenMatches(token, updated.data);
    return { ok: true, data: await buildSessionSnapshot(false) };
  }

  async function uploadStagedProfileImage(
    scope: string,
    rawHandle: unknown,
    upload: (token: string, image: StagedFeedImageRecord) => Promise<StudioResult<StudioAccountSummary>>,
  ): Promise<StudioResult<StudioSessionSnapshot>> {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    const handle = typeof rawHandle === "string" ? rawHandle : "";
    const image = stagedImages.get(handle);
    if (!image) {
      return { ok: false, kind: "validation", message: "That image expired. Please choose it again." };
    }
    const updated = await upload(auth.data, image);
    if (updated.ok) {
      stagedImages.delete(handle);
    }
    return applyAccountUpdate(scope, auth.data, updated);
  }

  registerHandle("openpets:studio-cover-upload", (_event, rawHandle: unknown) => (
    uploadStagedProfileImage("studio-cover-upload", rawHandle, (token, image) => (
      client.uploadCover(token, image.bytes, image.name, image.mimeType)
    ))
  ));

  registerHandle("openpets:studio-cover-template", async (_event, rawTemplateId: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!isProfileCoverTemplateId(rawTemplateId)) {
      return { ok: false, kind: "validation", message: "Unknown cover." } as const;
    }
    const bytes = await readCoverTemplate(rawTemplateId);
    const updated = await client.uploadCover(auth.data, bytes, `${rawTemplateId}.webp`, "image/webp", rawTemplateId);
    return applyAccountUpdate("studio-cover-template", auth.data, updated);
  });

  registerHandle("openpets:studio-avatar-upload", (_event, rawHandle: unknown) => (
    uploadStagedProfileImage("studio-avatar-upload", rawHandle, (token, image) => (
      client.uploadAvatar(token, image.bytes, image.name, image.mimeType)
    ))
  ));

  registerHandle("openpets:studio-avatar-delete", async () => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    return applyAccountUpdate("studio-avatar-delete", auth.data, await client.deleteAvatar(auth.data));
  });

  registerHandle("openpets:feed-notifications-list", async (_event, rawOptions?: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    const rawBefore =
      rawOptions && typeof rawOptions === "object" && !Array.isArray(rawOptions)
        ? (rawOptions as Record<string, unknown>).before
        : undefined;
    const before = typeof rawBefore === "number" && Number.isFinite(rawBefore) && rawBefore > 0 ? Math.floor(rawBefore) : undefined;
    return logFailure("notifications-list", await client.getNotifications(auth.data, { before }));
  });

  registerHandle("openpets:feed-notifications-unread", async () => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    return logFailure("notifications-unread", await client.getUnreadNotificationCount(auth.data));
  });

  registerHandle("openpets:feed-notifications-read", async (_event, rawUpTo?: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    const upTo = typeof rawUpTo === "number" && Number.isFinite(rawUpTo) && rawUpTo > 0 ? Math.floor(rawUpTo) : undefined;
    return logFailure("notifications-read", await client.markNotificationsRead(auth.data, upTo));
  });

  // -------------------------------------------------------------------------
  // Hearts, Comments & Reports
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-heart", async (_event, rawInput: unknown) => {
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

  registerHandle("openpets:feed-comments-list", async (_event, rawInput: unknown) => {
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid comments request." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    if (!isCommentKind(input.kind) || typeof input.id !== "string" || !isSafeIdForComment(input.id)) {
      return { ok: false, kind: "validation", message: "Invalid comments request." } as const;
    }
    return logFailure("comments-list", await client.getComments(input.kind, input.id, sessionStore.getToken()));
  });

  registerHandle("openpets:feed-comment-add", async (_event, rawInput: unknown) => {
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

  registerHandle("openpets:feed-comment-delete", async (_event, rawCommentId: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (typeof rawCommentId !== "string" || !STUDIO_PROJECT_ID_PATTERN.test(rawCommentId)) {
      return { ok: false, kind: "validation", message: "Invalid comment id." } as const;
    }
    return logFailure("comment-delete", await client.deleteComment(auth.data, rawCommentId));
  });

  registerHandle("openpets:feed-report", async (_event, rawInput: unknown) => {
    const auth = requireSignedInToken();
    if (!auth.ok) return auth;
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid report request." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, STUDIO_FEED_LIMITS.maxReportReasonLength) : "";
    if (!isReportKind(input.kind) || typeof input.id !== "string" || !isSafeIdForReport(input.kind, input.id) || !reason) {
      return { ok: false, kind: "validation", message: "Choose a report reason." } as const;
    }
    return logFailure("report", await client.report(auth.data, input.kind, input.id, reason));
  });

  // -------------------------------------------------------------------------
  // Tweet-simple Quick Post & staged attachments
  // -------------------------------------------------------------------------

  registerHandle("openpets:feed-pick-images", async (event, rawRemaining?: unknown) => {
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

  registerHandle("openpets:feed-stage-image-bytes", async (_event, rawInput: unknown) => {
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

  registerHandle("openpets:feed-unstage-image", (_event, rawHandle: unknown) => {
    if (typeof rawHandle === "string") {
      stagedImages.delete(rawHandle);
    }
    return { ok: true as const };
  });

  registerHandle("openpets:feed-moment-create", async (_event, rawInput: unknown): Promise<StudioResult<{ readonly moment: FeedMoment; readonly shareUrl: string }>> => {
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

    const { backdrop, pose } = input;
    if (backdrop !== undefined && !isPostBackdropId(backdrop)) {
      return { ok: false, kind: "validation", message: "Unknown background." };
    }
    if (pose !== undefined && !isPostPoseId(pose)) {
      return { ok: false, kind: "validation", message: "Unknown pose." };
    }

    const pets: Array<{
      readonly ref: { readonly source: "catalog" | "community"; readonly id: string };
      readonly row?: PostPoseId;
    }> = [];
    if (input.petRef && typeof input.petRef === "object" && !Array.isArray(input.petRef)) {
      const refObj = input.petRef as Record<string, unknown>;
      const source = refObj.source === "catalog" || refObj.source === "community" ? refObj.source : null;
      const petId = typeof refObj.id === "string" ? refObj.id.trim() : "";
      if (source && STUDIO_SAFE_ID_PATTERN.test(petId)) {
        pets.push({ ref: { source, id: petId }, ...(pose ? { row: pose } : {}) });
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
      ...(backdrop && pets.length > 0 ? { scene: backdrop } : {}),
    });
    if (!created.ok) {
      return logFailure("moment-create", created);
    }

    for (const record of records) {
      stagedImages.delete(record.handle);
    }
    logger.debug("studio moment posted", { momentId: created.data.id, images: uploadedIds.length, pets: pets.length, backdrop });
    return {
      ok: true,
      data: {
        moment: created.data,
        shareUrl: buildShareUrl({ kind: "moment", id: created.data.id }),
      },
    };
  });

  registerHandle("openpets:feed-moment-delete", async (_event, rawMomentId: unknown) => {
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

  registerHandle("openpets:feed-list-community-pets", (_event, options: unknown) => {
    const fresh = typeof options === "object" && options !== null && "fresh" in options && options.fresh === true;
    return communityGallery.list({ fresh });
  });

  registerHandle("openpets:feed-list-featured-pets", async () => (
    logFailure("featured-pets", await client.getFeaturedGalleryPets())
  ));

  registerHandle("openpets:feed-set-pet-featured", async (_event, rawTarget: unknown, rawFeatured: unknown) => {
    const tokenResult = requireSignedInToken();
    if (!tokenResult.ok) return tokenResult;
    const target = parseFeaturedPetTarget(rawTarget);
    if (!target || typeof rawFeatured !== "boolean") {
      return { ok: false, kind: "validation", message: "Invalid featured pet." } as const;
    }
    const result = await client.setPetFeatured(tokenResult.data, target, rawFeatured);
    if (result.ok) {
      communityGallery.expire();
      logger.debug("pet featured", { source: target.source, id: target.id, featured: rawFeatured });
    }
    return logFailure("set-pet-featured", result);
  });

  registerHandle("openpets:feed-install-community-pet", async (_event, rawProjectId: unknown) => {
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

  registerHandle("openpets:feed-copy-share-link", (_event, rawTarget: unknown) => {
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

  registerHandle("openpets:feed-open-studio-path", async (_event, rawPath: unknown) => {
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
        pendingNewAccountToken = exchanged.data.newAccount ? exchanged.data.token : null;
      } catch (error) {
        return {
          ok: false,
          kind: "server",
          message: error instanceof Error ? error.message : "Failed to save Studio session.",
        };
      }
      logger.debug("studio Google desktop sign-in completed", { userId: exchanged.data.user.id });
      return { ok: true, data: await buildSessionSnapshot(true, exchanged.data.newAccount) };
    },
  };
}
