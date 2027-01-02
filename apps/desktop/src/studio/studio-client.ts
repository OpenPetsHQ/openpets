/**
 * Bounded main-process HTTPS client for the OpenPets Studio social & auth API.
 * Targets `marketplaceOrigin()` (`https://studio-api.openpets.dev`), attaches
 * optional Bearer tokens, enforces timeouts and response byte caps, and maps
 * HTTP/network failures into structured `StudioResult<T>` values.
 */

import { BoundedHttpError, fetchBoundedResponse } from "../shared/bounded-http.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import { parseSupportConversation, type SupportConversation } from "../support/support-contract.js";
import { parseEarnSnapshot, type EarnSnapshot } from "./earn-contract.js";
import type { PostBackdropId } from "./post-picture.js";
import type { ProfileCoverTemplateId } from "./profile-cover-templates.js";
import {
  parseStudioAccountOverviewFromMe,
  parseStudioBillingConfirm,
  parseStudioBillingPacks,
  parseStudioBillingPurchases,
  parseStudioMotionUnlockPurchase,
  parseStudioProjectList,
  parseStudioProjectSummary,
  type StudioAccountOverview,
  type StudioBillingConfirmResult,
  type StudioBillingPacksResult,
  type StudioCreditPurchase,
  type StudioEditedFrames,
  type StudioFramePicks,
  type StudioMotionUnlockPurchaseResult,
  type StudioProjectSummary,
  type StudioRemixSource,
  type StudioStyleId,
  type StudioTakeRef,
} from "./studio-billing-contract.js";
import { STUDIO_PET_KINDS, type StudioNewClip, type StudioPetKind } from "./studio-clips-contract.js";
import {
  parseChallengeDetail,
  parseChallengeEntry,
  parseChallengesSnapshot,
  parseCreatorMomentsPage,
  parseLeaderboard,
  parseCreatorProfile,
  parseFeedMoment,
  parseFeedPage,
  parseNotificationsPage,
  parsePetChoiceRound,
  parsePetChoiceSnapshot,
  parseStudioAccountFromMe,
  parseStudioAuthProviders,
  parseStudioComment,
  parseStudioCommentThread,
  parseStudioCommunityPetsPage,
  parseStudioEmailStart,
  parseStudioHeartResult,
  parseStudioMotionUnlocksSnapshot,
  parseStudioSignInResult,
  parseStudioUploadResult,
  parseUnreadNotificationCount,
  STUDIO_FEED_LIMITS,
  type FeedMoment,
  type FeedPage,
  type PetChoiceRound,
  type PetChoiceSnapshot,
  parseFeaturedGalleryPets,
  type FeaturedPetTarget,
  type StudioAccountSummary,
  type StudioAuthProviders,
  type StudioAuthSignInResult,
  type StudioChallengeDetail,
  type StudioChallengeEntry,
  type StudioChallengeSort,
  type StudioChallengesSnapshot,
  type StudioComment,
  type StudioCommentTargetKind,
  type StudioCommentThread,
  type StudioCommunityPetsPage,
  type StudioCreatorMomentsPage,
  type StudioLeaderboard,
  type StudioLeaderboardId,
  type StudioLeaderboardPeriod,
  type StudioCreatorProfile,
  type StudioEmailStartResult,
  type StudioErrorKind,
  type StudioHeartResult,
  type StudioHeartTargetKind,
  type StudioMotionUnlocksSnapshot,
  type StudioNotificationsPage,
  type StudioProfilePreferencesInput,
  type StudioReportTargetKind,
  type StudioResult,
  type StudioUploadResult,
} from "./studio-contract.js";

const defaultTimeoutMs = 8_000;
const uploadTimeoutMs = 20_000;
/** Studio may prepare images before it answers, and giving up early on paid work invites paying twice. */
const studioWorkTimeoutMs = 60_000;
const maxResponseBytes = 2 * 1024 * 1024;
/** The frames of one animation side by side; Studio takes none larger either. */
const maxStripBytes = 4 * 1024 * 1024;

export interface StudioMomentCreateInput {
  readonly caption: string;
  readonly scene?: PostBackdropId;
  readonly images?: readonly string[];
  readonly pets?: ReadonlyArray<{
    readonly ref: { readonly source: "catalog" | "community" | "own"; readonly id: string };
    readonly row?: string;
    readonly x?: number;
    readonly flip?: boolean;
  }>;
}

export interface StudioProjectCreateInput {
  readonly kind: StudioPetKind;
  readonly name: string;
  readonly concept: string;
  readonly style: StudioStyleId;
  readonly looks: number;
  readonly photos?: ReadonlyArray<{
    readonly bytes: Uint8Array;
    readonly filename: string;
    readonly mimeType: string;
  }>;
  readonly remix?: StudioRemixSource;
}

export interface StudioOutfitInput {
  readonly name: string;
  /** What the pet wears. */
  readonly description: string;
  readonly looks: number;
}

export interface StudioProjectDetailsInput {
  readonly name?: string;
  readonly description?: string;
}

export interface StudioProjectMoreLooksInput {
  readonly looks: number;
  readonly concept?: string;
  readonly style?: StudioStyleId;
}

export interface StudioClient {
  getAuthProviders(): Promise<StudioResult<StudioAuthProviders>>;
  startEmailAuth(email: string): Promise<StudioResult<StudioEmailStartResult>>;
  verifyEmailAuth(challengeId: string, code: string): Promise<StudioResult<StudioAuthSignInResult>>;
  startGoogleDesktopAuth(desktopChallenge: string, desktopNonce: string): Promise<StudioResult<{ readonly url: string }>>;
  exchangeDesktopAuthCode(code: string, codeVerifier: string): Promise<StudioResult<StudioAuthSignInResult>>;
  getMe(token: string): Promise<StudioResult<StudioAccountSummary>>;
  getAccountOverview(token: string): Promise<StudioResult<StudioAccountOverview>>;
  logout(token: string): Promise<StudioResult<{ readonly ok: true }>>;

  getBillingPacks(token: string): Promise<StudioResult<StudioBillingPacksResult>>;
  startBillingCheckout(
    token: string,
    priceId: string,
    returnTo: string,
  ): Promise<StudioResult<{ readonly url: string }>>;
  confirmBillingCheckout(token: string, sessionId: string): Promise<StudioResult<StudioBillingConfirmResult>>;
  getBillingPurchases(token: string): Promise<StudioResult<readonly StudioCreditPurchase[]>>;

  /** Free credits: what the account earned and what each way pays. */
  getEarn(token: string): Promise<StudioResult<EarnSnapshot>>;
  /** Records whose invite brought this account; both sides are paid at its first purchase. */
  joinInvite(token: string, code: string): Promise<StudioResult<EarnSnapshot>>;

  getFeed(options?: { readonly before?: number; readonly token?: string | null }): Promise<StudioResult<FeedPage>>;
  /** Pets shared by Studio creators, newest first. */
  getCommunityPets(options?: { readonly offset?: number }): Promise<StudioResult<StudioCommunityPetsPage>>;
  getPetChoice(token?: string | null): Promise<StudioResult<PetChoiceSnapshot>>;
  votePetChoice(token: string, roundId: string, candidate: number): Promise<StudioResult<PetChoiceRound>>;
  getChallenges(
    token?: string | null,
    options?: { readonly surface?: "community" | "plugins" },
  ): Promise<StudioResult<StudioChallengesSnapshot>>;
  getChallenge(
    slug: string,
    options?: { readonly token?: string | null; readonly sort?: StudioChallengeSort; readonly offset?: number },
  ): Promise<StudioResult<StudioChallengeDetail>>;
  enterChallenge(
    token: string,
    slug: string,
    kind: "pet" | "moment",
    id: string,
  ): Promise<StudioResult<StudioChallengeEntry>>;
  postChallengePhoto(
    token: string,
    slug: string,
    imageId: string,
    caption: string,
  ): Promise<StudioResult<FeedMoment>>;

  getCreatorProfile(username: string, token?: string | null): Promise<StudioResult<StudioCreatorProfile>>;
  getCreatorMoments(
    username: string,
    options?: { readonly token?: string | null; readonly before?: number },
  ): Promise<StudioResult<StudioCreatorMomentsPage>>;
  getLeaderboard(
    board: StudioLeaderboardId,
    period: StudioLeaderboardPeriod,
    token?: string | null,
  ): Promise<StudioResult<StudioLeaderboard>>;
  updateProfilePreferences(
    token: string,
    input: StudioProfilePreferencesInput,
  ): Promise<StudioResult<StudioAccountSummary>>;
  uploadCover(
    token: string,
    bytes: Uint8Array,
    filename: string,
    mimeType: string,
    /** Names the app's own cover these bytes are, so Studio can say which one is in use. */
    template?: ProfileCoverTemplateId,
  ): Promise<StudioResult<StudioAccountSummary>>;
  uploadAvatar(
    token: string,
    bytes: Uint8Array,
    filename: string,
    mimeType: string,
  ): Promise<StudioResult<StudioAccountSummary>>;
  deleteAvatar(token: string): Promise<StudioResult<StudioAccountSummary>>;

  getNotifications(
    token: string,
    options?: { readonly before?: number },
  ): Promise<StudioResult<StudioNotificationsPage>>;
  getUnreadNotificationCount(token: string): Promise<StudioResult<number>>;
  markNotificationsRead(token: string, upTo?: number): Promise<StudioResult<number>>;

  /** The user's private conversation with the OpenPets team. */
  getSupportConversation(token: string): Promise<StudioResult<SupportConversation>>;
  sendSupportMessage(token: string, body: string): Promise<StudioResult<SupportConversation>>;
  markSupportRead(token: string): Promise<StudioResult<number>>;

  /** Puts a badge the app counted itself on the user's profile, or takes it off again. */
  setUsageBadgeShown(token: string, badgeId: string, shown: boolean): Promise<StudioResult<{ readonly shown: boolean }>>;

  /** Ids of the official pets the team features; a shared pet says so itself. */
  getFeaturedGalleryPets(): Promise<StudioResult<readonly string[]>>;
  setPetFeatured(token: string, target: FeaturedPetTarget, featured: boolean): Promise<StudioResult<{ readonly ok: true }>>;
  setHeart(token: string, kind: StudioHeartTargetKind, id: string, on: boolean): Promise<StudioResult<StudioHeartResult>>;
  getComments(kind: StudioCommentTargetKind, id: string, token?: string | null): Promise<StudioResult<StudioCommentThread>>;
  addComment(
    token: string,
    input: { readonly kind: StudioCommentTargetKind; readonly id: string; readonly body: string; readonly parentId?: string },
  ): Promise<StudioResult<StudioComment>>;
  deleteComment(token: string, commentId: string): Promise<StudioResult<{ readonly ok: true }>>;
  report(token: string, kind: StudioReportTargetKind, id: string, reason: string): Promise<StudioResult<{ readonly ok: true }>>;

  uploadImage(token: string, bytes: Uint8Array, filename: string, mimeType: string): Promise<StudioResult<StudioUploadResult>>;
  createMoment(token: string, input: StudioMomentCreateInput): Promise<StudioResult<FeedMoment>>;
  deleteMoment(token: string, momentId: string): Promise<StudioResult<{ readonly ok: true }>>;

  getMotionUnlocks(token: string): Promise<StudioResult<StudioMotionUnlocksSnapshot>>;
  claimMotionUnlock(token: string, targetKey: string): Promise<StudioResult<StudioMotionUnlocksSnapshot>>;
  purchaseMotionUnlock(token: string, targetKey: string): Promise<StudioResult<StudioMotionUnlockPurchaseResult>>;

  listProjects(token: string): Promise<StudioResult<readonly StudioProjectSummary[]>>;
  getProject(token: string, projectId: string): Promise<StudioResult<StudioProjectSummary>>;
  createProject(token: string, input: StudioProjectCreateInput): Promise<StudioResult<StudioProjectSummary>>;
  /** Copies an official pet, with its outfits, into the user's own pets. Free. */
  copyGalleryPet(token: string, petId: string): Promise<StudioResult<StudioProjectSummary>>;
  /** Starts an outfit of a finished pet and answers with the outfit's own project. */
  createOutfit(
    token: string,
    projectId: string,
    input: StudioOutfitInput,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Deletes an outfit with its drawings and answers with the pet. */
  deleteOutfit(token: string, projectId: string, outfitId: string): Promise<StudioResult<StudioProjectSummary>>;
  moreProjectLooks(
    token: string,
    projectId: string,
    input: StudioProjectMoreLooksInput,
  ): Promise<StudioResult<StudioProjectSummary>>;
  retryProjectLook(
    token: string,
    projectId: string,
    candidateIndex: number,
  ): Promise<StudioResult<StudioProjectSummary>>;
  approveProjectLook(
    token: string,
    projectId: string,
    candidateIndex: number,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Draws one animation again; `eyes` redraws both looking directions together. */
  redoProjectAnimation(
    token: string,
    projectId: string,
    jobId: string,
    note: string,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Adds an animation to a Motion or Pixel pet. */
  addClip(token: string, projectId: string, clip: StudioNewClip): Promise<StudioResult<StudioProjectSummary>>;
  /** Makes one clip again; its earlier versions stay. */
  redoClip(
    token: string,
    projectId: string,
    clipId: string,
    note: string,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Puts another version of a clip in the pet. Free. */
  useClipTake(
    token: string,
    projectId: string,
    clipId: string,
    takeId: number,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Only clips the pet did not come with can go. */
  removeClip(token: string, projectId: string, clipId: string): Promise<StudioResult<StudioProjectSummary>>;
  /** The frames of one version of an animation, side by side as a PNG. */
  getAnimationTake(token: string, projectId: string, take: StudioTakeRef): Promise<StudioResult<Uint8Array>>;
  /** Chooses which version each frame comes from. Free. */
  pickAnimationFrames(
    token: string,
    projectId: string,
    row: StudioFramePicks,
  ): Promise<StudioResult<StudioProjectSummary>>;
  /** Saves changed frames as a new version and uses it. Free. */
  saveEditedFrames(
    token: string,
    projectId: string,
    row: StudioEditedFrames,
  ): Promise<StudioResult<StudioProjectSummary>>;
  updateProjectDetails(
    token: string,
    projectId: string,
    details: StudioProjectDetailsInput,
  ): Promise<StudioResult<StudioProjectSummary>>;
  setProjectSharing(
    token: string,
    projectId: string,
    isPublic: boolean,
  ): Promise<StudioResult<StudioProjectSummary>>;
  deleteProject(token: string, projectId: string): Promise<StudioResult<{ readonly ok: true }>>;
}

function classifyStatus(status: number): StudioErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 402) return "insufficient_credits";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 400 && status < 500) return "validation";
  return "server";
}

function extractErrorDetail(rawText: string, fallback: string): string {
  try {
    const parsed = JSON.parse(rawText) as { readonly detail?: unknown };
    if (typeof parsed.detail === "string" && parsed.detail.trim().length > 0) {
      return parsed.detail.trim();
    }
  } catch {
    // Non-JSON error body; fall back to status message.
    return fallback;
  }
  return fallback;
}

export function createStudioClient(options: {
  readonly origin?: () => string;
  readonly fetchImpl?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
  readonly uploadTimeoutMs?: number;
  readonly onUnauthorized?: (failedToken: string) => void;
} = {}): StudioClient {
  const resolveOrigin = options.origin ?? marketplaceOrigin;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const requestTimeout = options.timeoutMs ?? defaultTimeoutMs;
  const imageUploadTimeout = options.uploadTimeoutMs ?? uploadTimeoutMs;

  interface StudioRequest {
    readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly path: string;
    readonly token?: string | null;
    readonly jsonBody?: unknown;
    readonly formData?: FormData;
    readonly timeoutMs?: number;
  }

  function executeRequest<T>(config: StudioRequest & {
    readonly parse: (raw: unknown, origin: string) => T;
  }): Promise<StudioResult<T>> {
    return sendRequest(config, async (lease, origin) => {
      const text = await lease.readText();
      let parsedJson: unknown = {};
      if (text.trim()) {
        try {
          parsedJson = JSON.parse(text);
        } catch {
          throw new Error("Invalid studio response JSON.");
        }
      }
      return config.parse(parsedJson, origin);
    });
  }

  async function sendRequest<T>(
    config: StudioRequest,
    readAnswer: (lease: Awaited<ReturnType<typeof fetchBoundedResponse>>, origin: string) => Promise<T>,
  ): Promise<StudioResult<T>> {
    let origin: string;
    try {
      origin = resolveOrigin();
    } catch {
      return { ok: false, kind: "server", message: "Invalid Studio API origin configuration." };
    }

    let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
    try {
      const url = new URL(config.path, origin);
      const headers: Record<string, string> = {
        Accept: "application/json",
      };
      if (config.token) {
        headers.Authorization = `Bearer ${config.token}`;
      }

      let body: string | FormData | undefined;
      if (config.formData) {
        body = config.formData;
      } else if (config.jsonBody !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(config.jsonBody);
      }

      lease = await fetchBoundedResponse(url, {
        fetchImpl,
        method: config.method,
        headers,
        body,
        timeoutMs: config.timeoutMs ?? requestTimeout,
        maxBytes: maxResponseBytes,
        redirect: "error",
        credentials: "omit",
        unrefTimeout: true,
        oversizedMessage: "Studio response exceeded size limit.",
      });
      const response = lease.response;
      if (!response.ok) {
        const text = await lease.readText();
        const kind = classifyStatus(response.status);
        if (kind === "unauthorized" && config.token) {
          options.onUnauthorized?.(config.token);
        }
        return {
          ok: false,
          kind,
          message: extractErrorDetail(text, `Studio request failed (${response.status}).`),
        };
      }

      return { ok: true, data: await readAnswer(lease, origin) };
    } catch (error) {
      const isAbort =
        (error instanceof BoundedHttpError && (error.kind === "timeout" || error.kind === "aborted"))
        || (error instanceof Error && error.name === "AbortError");
      const isServerResponseError =
        error instanceof Error
        && (error.message.startsWith("Invalid studio") || error.message.startsWith("Studio response exceeded"));
      const message = isAbort
        ? "Studio request timed out. Check your connection and try again."
        : isServerResponseError
          ? error.message
          : "Unable to reach OpenPets Studio. Check your connection and try again.";
      const kind: StudioErrorKind = isServerResponseError ? "server" : "offline";
      return { ok: false, kind, message };
    } finally {
      await lease?.release();
    }
  }

  async function uploadImageFile<T>(config: {
    readonly method: "POST" | "PUT";
    readonly path: string;
    readonly token: string;
    readonly bytes: Uint8Array;
    readonly filename: string;
    readonly mimeType: string;
    readonly fields?: Readonly<Record<string, string>>;
    readonly parse: (raw: unknown, origin: string) => T;
  }): Promise<StudioResult<T>> {
    if (config.bytes.byteLength === 0) {
      return { ok: false, kind: "validation", message: "Image file is empty." };
    }
    if (config.bytes.byteLength > STUDIO_FEED_LIMITS.maxUploadBytes) {
      return { ok: false, kind: "validation", message: "Each image must be under 10 MB." };
    }
    const formData = new FormData();
    const copy = new Uint8Array(config.bytes.byteLength);
    copy.set(config.bytes);
    formData.append("file", new Blob([copy], { type: config.mimeType }), config.filename);
    for (const [name, value] of Object.entries(config.fields ?? {})) {
      formData.append(name, value);
    }
    return executeRequest({
      method: config.method,
      path: config.path,
      token: config.token,
      formData,
      timeoutMs: imageUploadTimeout,
      parse: config.parse,
    });
  }

  return {
    getAuthProviders() {
      return executeRequest({
        method: "GET",
        path: "/api/auth/providers",
        parse: (raw) => parseStudioAuthProviders(raw),
      });
    },

    startEmailAuth(email) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/email/start",
        jsonBody: { email: email.trim() },
        parse: (raw) => parseStudioEmailStart(raw),
      });
    },

    verifyEmailAuth(challengeId, code) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/email/verify",
        jsonBody: { challengeId, code: code.trim() },
        parse: (raw, origin) => parseStudioSignInResult(raw, origin),
      });
    },

    startGoogleDesktopAuth(desktopChallenge, desktopNonce) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/google/start",
        jsonBody: {
          returnTo: "/studio",
          desktopChallenge,
          desktopNonce,
        },
        parse: (raw) => {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("Invalid studio Google auth response.");
          }
          const urlValue = (raw as Record<string, unknown>).url;
          if (typeof urlValue !== "string") {
            throw new Error("Invalid studio Google auth URL.");
          }
          let parsed: URL;
          try {
            parsed = new URL(urlValue);
          } catch {
            throw new Error("Invalid studio Google auth URL.");
          }
          if (parsed.protocol !== "https:" || parsed.hostname !== "accounts.google.com") {
            throw new Error("Invalid studio Google auth URL.");
          }
          return { url: parsed.href };
        },
      });
    },

    exchangeDesktopAuthCode(code, codeVerifier) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/desktop/exchange",
        jsonBody: { code, codeVerifier },
        parse: (raw, origin) => parseStudioSignInResult(raw, origin),
      });
    },

    getMe(token) {
      return executeRequest({
        method: "GET",
        path: "/api/auth/me",
        token,
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    logout(token) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/logout",
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    getFeed(query = {}) {
      const params = new URLSearchParams({ tab: "foryou" });
      if (typeof query.before === "number" && Number.isFinite(query.before) && query.before > 0) {
        params.set("before", String(Math.floor(query.before)));
      }
      return executeRequest({
        method: "GET",
        path: `/api/feed?${params.toString()}`,
        token: query.token ?? null,
        parse: (raw, origin) => parseFeedPage(raw, origin),
      });
    },

    getCommunityPets(query = {}) {
      const params = new URLSearchParams({ sort: "new" });
      if (typeof query.offset === "number" && Number.isFinite(query.offset) && query.offset > 0) {
        params.set("offset", String(Math.floor(query.offset)));
      }
      return executeRequest({
        method: "GET",
        path: `/api/community?${params.toString()}`,
        token: null,
        parse: (raw, origin) => parseStudioCommunityPetsPage(raw, origin),
      });
    },

    getPetChoice(token = null) {
      return executeRequest({
        method: "GET",
        path: "/api/pet-choice",
        token,
        parse: (raw, origin) => parsePetChoiceSnapshot(raw, origin),
      });
    },

    votePetChoice(token, roundId, candidate) {
      return executeRequest({
        method: "PUT",
        path: `/api/pet-choice/${encodeURIComponent(roundId)}/vote`,
        token,
        jsonBody: { candidate },
        parse: (raw, origin) => parsePetChoiceRound(raw, origin),
      });
    },

    getChallenges(token = null, options = {}) {
      const surface = options.surface ?? "community";
      const params = new URLSearchParams({ surface });
      return executeRequest({
        method: "GET",
        path: `/api/challenges?${params.toString()}`,
        token,
        parse: (raw, origin) => parseChallengesSnapshot(raw, origin),
      });
    },

    getChallenge(slug, options = {}) {
      const params = new URLSearchParams();
      if (options.sort) params.set("sort", options.sort);
      if (typeof options.offset === "number" && Number.isFinite(options.offset) && options.offset > 0) {
        params.set("offset", String(Math.floor(options.offset)));
      }
      const query = params.toString();
      return executeRequest({
        method: "GET",
        path: `/api/challenges/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`,
        token: options.token ?? null,
        parse: (raw, origin) => parseChallengeDetail(raw, origin),
      });
    },

    enterChallenge(token, slug, kind, id) {
      return executeRequest({
        method: "POST",
        path: `/api/challenges/${encodeURIComponent(slug)}/enter`,
        token,
        jsonBody: { kind, id },
        parse: (raw, origin) => {
          const parsed = parseChallengeEntry(raw, origin);
          if (!parsed) throw new Error("Invalid studio challenge entry.");
          return parsed;
        },
      });
    },

    postChallengePhoto(token, slug, imageId, caption) {
      return executeRequest({
        method: "POST",
        path: `/api/challenges/${encodeURIComponent(slug)}/photo`,
        token,
        jsonBody: { image: imageId, caption },
        parse: (raw, origin) => parseFeedMoment(raw, origin),
      });
    },

    getCreatorProfile(username, token = null) {
      return executeRequest({
        method: "GET",
        path: `/api/creators/${encodeURIComponent(username)}`,
        token,
        parse: (raw, origin) => parseCreatorProfile(raw, origin),
      });
    },

    getCreatorMoments(username, options = {}) {
      const params = new URLSearchParams();
      if (typeof options.before === "number" && Number.isFinite(options.before) && options.before > 0) {
        params.set("before", String(options.before));
      }
      const query = params.toString();
      return executeRequest({
        method: "GET",
        path: `/api/creators/${encodeURIComponent(username)}/moments${query ? `?${query}` : ""}`,
        token: options.token ?? null,
        parse: (raw, origin) => parseCreatorMomentsPage(raw, origin),
      });
    },

    getLeaderboard(board, period, token = null) {
      return executeRequest({
        method: "GET",
        path: `/api/leaderboards/${board}?period=${period}`,
        token,
        parse: (raw, origin) => parseLeaderboard(raw, origin),
      });
    },

    updateProfilePreferences(token, input) {
      return executeRequest({
        method: "PUT",
        path: "/api/auth/preferences",
        token,
        jsonBody: input,
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    uploadCover(token, bytes, filename, mimeType, template) {
      return uploadImageFile({
        method: "PUT",
        path: "/api/auth/cover",
        token,
        bytes,
        filename,
        mimeType,
        fields: template ? { template } : {},
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    uploadAvatar(token, bytes, filename, mimeType) {
      return uploadImageFile({
        method: "PUT",
        path: "/api/auth/avatar",
        token,
        bytes,
        filename,
        mimeType,
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    deleteAvatar(token) {
      return executeRequest({
        method: "DELETE",
        path: "/api/auth/avatar",
        token,
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    getNotifications(token, options = {}) {
      const params = new URLSearchParams();
      if (typeof options.before === "number" && Number.isFinite(options.before) && options.before > 0) {
        params.set("before", String(Math.floor(options.before)));
      }
      const query = params.toString();
      return executeRequest({
        method: "GET",
        path: `/api/notifications${query ? `?${query}` : ""}`,
        token,
        parse: (raw, origin) => parseNotificationsPage(raw, origin),
      });
    },

    getUnreadNotificationCount(token) {
      return executeRequest({
        method: "GET",
        path: "/api/notifications/unread",
        token,
        parse: (raw) => parseUnreadNotificationCount(raw),
      });
    },

    markNotificationsRead(token, upTo) {
      return executeRequest({
        method: "POST",
        path: "/api/notifications/read",
        token,
        jsonBody: typeof upTo === "number" && Number.isFinite(upTo) ? { upTo: Math.floor(upTo) } : {},
        parse: (raw) => parseUnreadNotificationCount(raw),
      });
    },

    getSupportConversation(token) {
      return executeRequest({
        method: "GET",
        path: "/api/support",
        token,
        parse: (raw) => parseSupportConversation(raw),
      });
    },

    sendSupportMessage(token, body) {
      return executeRequest({
        method: "POST",
        path: "/api/support",
        token,
        jsonBody: { body, page: "OpenPets app" },
        parse: (raw) => parseSupportConversation(raw),
      });
    },

    markSupportRead(token) {
      return executeRequest({
        method: "POST",
        path: "/api/support/read",
        token,
        jsonBody: {},
        parse: (raw) => parseUnreadNotificationCount(raw),
      });
    },

    setUsageBadgeShown(token, badgeId, shown) {
      return executeRequest({
        method: "PUT",
        path: `/api/me/usage-badges/${encodeURIComponent(badgeId)}`,
        token,
        jsonBody: { on: shown },
        parse: () => ({ shown }),
      });
    },

    getFeaturedGalleryPets() {
      return executeRequest({
        method: "GET",
        path: "/api/gallery/featured",
        parse: (raw) => parseFeaturedGalleryPets(raw),
      });
    },

    setPetFeatured(token, { source, id }, featured) {
      return executeRequest({
        method: "PATCH",
        path: `/api/admin/${source}/${encodeURIComponent(id)}`,
        token,
        jsonBody: { featured },
        parse: () => ({ ok: true as const }),
      });
    },

    setHeart(token, kind, id, on) {
      const path =
        kind === "moment"
          ? `/api/moments/${encodeURIComponent(id)}/heart`
          : kind === "pet"
            ? `/api/community/${encodeURIComponent(id)}/heart`
            : `/api/marketplace/plugins/${encodeURIComponent(id)}/heart`;
      return executeRequest({
        method: "PUT",
        path,
        token,
        jsonBody: { on },
        parse: (raw) => parseStudioHeartResult(raw),
      });
    },

    getComments(kind, id, token = null) {
      const params = new URLSearchParams({ kind, id });
      return executeRequest({
        method: "GET",
        path: `/api/comments?${params.toString()}`,
        token,
        parse: (raw, origin) => parseStudioCommentThread(raw, origin),
      });
    },

    addComment(token, input) {
      return executeRequest({
        method: "POST",
        path: "/api/comments",
        token,
        jsonBody: {
          kind: input.kind,
          id: input.id,
          body: input.body,
          ...(input.parentId ? { parentId: input.parentId } : {}),
        },
        parse: (raw, origin) => parseStudioComment(raw, origin),
      });
    },

    deleteComment(token, commentId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/comments/${encodeURIComponent(commentId)}`,
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    report(token, kind, id, reason) {
      const path =
        kind === "moment"
          ? `/api/moments/${encodeURIComponent(id)}/report`
          : kind === "pet"
            ? `/api/community/${encodeURIComponent(id)}/report`
            : kind === "creator"
              ? `/api/creators/${encodeURIComponent(id)}/report`
              : `/api/comments/${encodeURIComponent(id)}/report`;
      return executeRequest({
        method: "POST",
        path,
        token,
        jsonBody: { reason },
        parse: () => ({ ok: true as const }),
      });
    },

    uploadImage(token, bytes, filename, mimeType) {
      return uploadImageFile({
        method: "POST",
        path: "/api/uploads",
        token,
        bytes,
        filename,
        mimeType,
        parse: (raw, origin) => parseStudioUploadResult(raw, origin),
      });
    },

    createMoment(token, input) {
      return executeRequest({
        method: "POST",
        path: "/api/moments",
        token,
        jsonBody: {
          caption: input.caption,
          scene: input.scene ?? null,
          images: input.images ?? [],
          pets: (input.pets ?? []).map((pet) => ({
            ref: pet.ref,
            row: pet.row ?? "idle",
            x: pet.x ?? 0.5,
            flip: pet.flip ?? false,
          })),
        },
        parse: (raw, origin) => parseFeedMoment(raw, origin),
      });
    },

    deleteMoment(token, momentId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/moments/${encodeURIComponent(momentId)}`,
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    getMotionUnlocks(token) {
      return executeRequest({
        method: "GET",
        path: "/api/motion-unlocks",
        token,
        parse: (raw) => parseStudioMotionUnlocksSnapshot(raw),
      });
    },

    claimMotionUnlock(token, targetKey) {
      return executeRequest({
        method: "POST",
        path: "/api/motion-unlocks/claim",
        token,
        jsonBody: { targetKey },
        parse: (raw) => parseStudioMotionUnlocksSnapshot(raw),
      });
    },

    getAccountOverview(token) {
      return executeRequest({
        method: "GET",
        path: "/api/auth/me",
        token,
        parse: (raw, origin) => parseStudioAccountOverviewFromMe(raw, origin),
      });
    },

    getBillingPacks(token) {
      return executeRequest({
        method: "GET",
        path: "/api/billing/packs",
        token,
        parse: (raw) => parseStudioBillingPacks(raw),
      });
    },

    startBillingCheckout(token, priceId, returnTo) {
      return executeRequest({
        method: "POST",
        path: "/api/billing/checkout",
        token,
        jsonBody: { price: priceId, returnTo },
        parse: (raw) => {
          const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
          if (typeof obj.url !== "string" || !obj.url.trim()) {
            throw new Error("Checkout response is missing URL.");
          }
          return { url: obj.url.trim() };
        },
      });
    },

    confirmBillingCheckout(token, sessionId) {
      return executeRequest({
        method: "POST",
        path: `/api/billing/checkout/${encodeURIComponent(sessionId)}/confirm`,
        token,
        parse: (raw) => parseStudioBillingConfirm(raw),
      });
    },

    getBillingPurchases(token) {
      return executeRequest({
        method: "GET",
        path: "/api/billing/purchases",
        token,
        parse: (raw) => parseStudioBillingPurchases(raw),
      });
    },

    getEarn(token) {
      return executeRequest({
        method: "GET",
        path: "/api/earn",
        token,
        parse: (raw) => parseEarnSnapshot(raw),
      });
    },

    joinInvite(token, code) {
      return executeRequest({
        method: "POST",
        path: "/api/earn/referral",
        token,
        jsonBody: { code },
        parse: (raw) => parseEarnSnapshot(raw),
      });
    },

    purchaseMotionUnlock(token, targetKey) {
      return executeRequest({
        method: "POST",
        path: "/api/motion-unlocks/purchase",
        token,
        jsonBody: { targetKey },
        parse: (raw) => parseStudioMotionUnlockPurchase(raw),
      });
    },

    listProjects(token) {
      return executeRequest({
        method: "GET",
        path: `/api/projects?kinds=${STUDIO_PET_KINDS.join(",")}`,
        token,
        parse: (raw, origin) => parseStudioProjectList(raw, origin),
      });
    },

    getProject(token, projectId) {
      return executeRequest({
        method: "GET",
        path: `/api/projects/${encodeURIComponent(projectId)}`,
        token,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    createProject(token, input) {
      const formData = new FormData();
      formData.append("kind", input.kind);
      formData.append("name", input.name);
      formData.append("concept", input.concept);
      formData.append("style", input.style);
      formData.append("looks", String(input.looks));
      for (const photo of input.photos ?? []) {
        const copy = new Uint8Array(photo.bytes.byteLength);
        copy.set(photo.bytes);
        formData.append("photos", new Blob([copy], { type: photo.mimeType }), photo.filename);
      }
      if (input.remix) {
        formData.append(input.remix.kind === "gallery" ? "remixCatalog" : "remixOf", input.remix.id);
      }
      return executeRequest({
        method: "POST",
        path: "/api/projects",
        token,
        formData,
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    copyGalleryPet(token, petId) {
      const formData = new FormData();
      formData.append("catalogId", petId);
      return executeRequest({
        method: "POST",
        path: "/api/projects/import",
        token,
        formData,
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    createOutfit(token, projectId, input) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/outfits`,
        token,
        jsonBody: { displayName: input.name, description: input.description, looks: input.looks },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    deleteOutfit(token, projectId, outfitId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/projects/${encodeURIComponent(projectId)}/outfits/${encodeURIComponent(outfitId)}`,
        token,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    moreProjectLooks(token, projectId, input) {
      const formData = new FormData();
      formData.append("looks", String(input.looks));
      if (input.concept !== undefined) {
        formData.append("concept", input.concept);
      }
      if (input.style !== undefined) {
        formData.append("style", input.style);
      }
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/candidates`,
        token,
        formData,
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    retryProjectLook(token, projectId, candidateIndex) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/candidates/${candidateIndex}/retry`,
        token,
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    approveProjectLook(token, projectId, candidateIndex) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/approve`,
        token,
        jsonBody: { candidate: candidateIndex },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    redoProjectAnimation(token, projectId, jobId, note) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/rows/${encodeURIComponent(jobId)}/redo`,
        token,
        jsonBody: { note },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    addClip(token, projectId, clip) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/clips`,
        token,
        jsonBody: "clipId" in clip ? { clip: clip.clipId } : { name: clip.name, description: clip.description },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    redoClip(token, projectId, clipId, note) {
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/clips/${encodeURIComponent(clipId)}/redo`,
        token,
        jsonBody: { note },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    useClipTake(token, projectId, clipId, takeId) {
      return executeRequest({
        method: "PUT",
        path: `/api/projects/${encodeURIComponent(projectId)}/clips/${encodeURIComponent(clipId)}/take`,
        token,
        jsonBody: { take: takeId },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    removeClip(token, projectId, clipId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/projects/${encodeURIComponent(projectId)}/clips/${encodeURIComponent(clipId)}`,
        token,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    getAnimationTake(token, projectId, { rowId, takeId }) {
      return sendRequest({
        method: "GET",
        path: `/api/projects/${encodeURIComponent(projectId)}/files/cells/${encodeURIComponent(rowId)}/${takeId}.png`,
        token,
        timeoutMs: imageUploadTimeout,
      }, async (lease) => new Uint8Array(await lease.readBytes(maxStripBytes)));
    },

    pickAnimationFrames(token, projectId, { rowId, picks }) {
      return executeRequest({
        method: "PUT",
        path: `/api/projects/${encodeURIComponent(projectId)}/rows/${encodeURIComponent(rowId)}/picks`,
        token,
        jsonBody: { picks },
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    saveEditedFrames(token, projectId, { rowId, strip }) {
      const formData = new FormData();
      const copy = new Uint8Array(strip.byteLength);
      copy.set(strip);
      formData.append("strip", new Blob([copy], { type: "image/png" }), `${rowId}.png`);
      return executeRequest({
        method: "POST",
        path: `/api/projects/${encodeURIComponent(projectId)}/rows/${encodeURIComponent(rowId)}/takes`,
        token,
        formData,
        timeoutMs: studioWorkTimeoutMs,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    updateProjectDetails(token, projectId, details) {
      return executeRequest({
        method: "PATCH",
        path: `/api/projects/${encodeURIComponent(projectId)}`,
        token,
        jsonBody: details,
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    setProjectSharing(token, projectId, isPublic) {
      return executeRequest({
        method: "PUT",
        path: `/api/projects/${encodeURIComponent(projectId)}/sharing`,
        token,
        jsonBody: { public: isPublic },
        parse: (raw, origin) => parseStudioProjectSummary(raw, origin),
      });
    },

    deleteProject(token, projectId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/projects/${encodeURIComponent(projectId)}`,
        token,
        parse: () => ({ ok: true as const }),
      });
    },
  };
}
